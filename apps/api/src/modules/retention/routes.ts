/**
 * The retention routes for organisation administrators: the settings, previewed before they are saved, holds that
 * keep a category, and a manual run of the cleanup.
 */
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import {
  RetentionConfig,
  RetentionHoldInput,
  RetentionPreviewInput,
  SaveRetention,
  type RetentionPreview,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import {
  cleanupRetentionFiles,
  lockTenant,
  previewCategories,
  runRetention,
  settings,
  state,
} from "../../retention/engine.js";
import type { ObjectStore } from "../../storage/store.js";

async function admin(tx: Tx, tenantId: string, userId: string) {
  await lockTenant(tx, tenantId);
  const [person] = await tx`select id from users where id = ${userId} and not external and erased_at is null
    and suspended_at is null and roles && array['global_admin', 'org_admin']`;
  if (!person) throw forbidden();
}
async function bump(tx: Tx, tenantId: string) {
  const current = await settings(tx, tenantId);
  await tx`insert into retention_settings(tenant_id, config, revision) values (${tenantId}, ${tx.json(current.config)}, ${current.revision + 1})
    on conflict(tenant_id) do update set revision = excluded.revision`;
}
/** Retention for organisation administrators; no answer of these routes is cached. */
export async function retentionRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("Cache-Control", "no-store");
    return payload;
  });
  const ctx: RetentionContext = { sql, store, admins };
  registerRetentionSettings(app, ctx);
  registerRetentionHolds(app, ctx);
}

/** What both parts of the retention routes share: the database, the store and the guard. */
type RetentionContext = { sql: Sql; store: ObjectStore; admins: { preHandler: preHandlerHookHandler[] } };

/** The settings: read, previewed, saved after a preview, and paused. */
function registerRetentionSettings(app: FastifyInstance, ctx: RetentionContext) {
  const { sql, admins } = ctx;
  app.get("/v1/admin/retention", admins, async (req) =>
    withTenant(sql, { tenantId: req.user.tid, system: true }, async (tx) => {
      await admin(tx, req.user.tid, req.user.sub);
      return state(tx, req.user.tid);
    }),
  );
  app.post("/v1/admin/retention/preview", admins, async (req): Promise<RetentionPreview> => {
    const body = parseBody(RetentionPreviewInput, req.body);
    return withTenant(sql, { tenantId: req.user.tid, system: true }, async (tx) => {
      await admin(tx, req.user.tid, req.user.sub);
      const current = await settings(tx, req.user.tid);
      if (current.revision !== body.expectedRevision)
        throw new HttpError(409, "retention_changed", "reload the retention settings");
      const categories = await previewCategories(tx, body.config);
      const [preview] = await tx<
        { id: string; expiresAt: Date }[]
      >`insert into retention_previews(tenant_id, actor_id, revision, config)
        values (${req.user.tid}, ${req.user.sub}, ${current.revision}, ${tx.json(body.config)}) returning id, expires_at`;
      await tx`delete from retention_previews where expires_at < now()`;
      return { id: preview!.id, revision: current.revision, expiresAt: preview!.expiresAt.toISOString(), categories };
    });
  });
  app.put("/v1/admin/retention", admins, async (req) => {
    const body = parseBody(SaveRetention, req.body);
    return withTenant(sql, { tenantId: req.user.tid, system: true }, async (tx) => {
      await admin(tx, req.user.tid, req.user.sub);
      const current = await settings(tx, req.user.tid);
      const [preview] = await tx<
        { config: unknown; revision: number }[]
      >`select config, revision from retention_previews
        where id = ${body.previewId} and actor_id = ${req.user.sub} and expires_at > now() for update`;
      if (
        !preview ||
        current.revision !== body.expectedRevision ||
        preview.revision !== current.revision ||
        JSON.stringify(RetentionConfig.parse(preview.config)) !== JSON.stringify(body.config)
      ) {
        throw new HttpError(409, "retention_preview_required", "preview these settings again before confirming");
      }
      await tx`insert into retention_settings(tenant_id, config, revision)
        values (${req.user.tid}, ${tx.json(body.config)}, ${current.revision + 1})
        on conflict(tenant_id) do update set config = excluded.config, revision = excluded.revision`;
      await tx`delete from retention_previews where id = ${body.previewId}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "retention.configured",
        details: { revision: current.revision + 1, enabled: body.config.enabled, days: body.config.days },
      });
      return state(tx, req.user.tid);
    });
  });
  app.post("/v1/admin/retention/pause", admins, async (req) =>
    withTenant(sql, { tenantId: req.user.tid, system: true }, async (tx) => {
      await admin(tx, req.user.tid, req.user.sub);
      const current = await settings(tx, req.user.tid);
      const config = { ...current.config, enabled: false };
      await tx`insert into retention_settings(tenant_id, config, revision) values (${req.user.tid}, ${tx.json(config)}, ${current.revision + 1})
      on conflict(tenant_id) do update set config = excluded.config, revision = excluded.revision`;
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "retention.paused" });
      return state(tx, req.user.tid);
    }),
  );
}

/** Holds that keep a category, released again, and a manual run of the cleanup. */
function registerRetentionHolds(app: FastifyInstance, ctx: RetentionContext) {
  const { sql, store, admins } = ctx;
  app.post("/v1/admin/retention/holds", admins, async (req, reply) => {
    const body = parseBody(RetentionHoldInput, req.body);
    const result = await withTenant(sql, { tenantId: req.user.tid, system: true }, async (tx) => {
      await admin(tx, req.user.tid, req.user.sub);
      const [row] = await tx<{ id: string }[]>`insert into retention_holds(tenant_id, category, reason, created_by)
        values (${req.user.tid}, ${body.category}, ${body.reason}, ${req.user.sub}) returning id`;
      await bump(tx, req.user.tid);
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "retention.hold_created",
        target: `retention-hold:${row!.id}`,
        details: { category: body.category },
      });
      return { id: row!.id };
    });
    return reply.code(201).send(result);
  });
  app.post("/v1/admin/retention/holds/:id/release", admins, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    parseBody(z.object({ confirm: z.literal(true) }), req.body);
    return withTenant(sql, { tenantId: req.user.tid, system: true }, async (tx) => {
      await admin(tx, req.user.tid, req.user.sub);
      const [hold] = await tx`select id from retention_holds where id = ${id}`;
      if (!hold) throw notFound("hold");
      const changed = await tx`update retention_holds set released_at = now(), released_by = ${req.user.sub}
        where id = ${id} and released_at is null returning id`;
      if (changed.length) {
        await bump(tx, req.user.tid);
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "retention.hold_released",
          target: `retention-hold:${id}`,
        });
      }
      return { ok: true };
    });
  });
  app.post("/v1/admin/retention/run", admins, async (req) => {
    parseBody(z.object({ confirm: z.literal(true) }), req.body);
    // runRetention repeats the current administrator check inside the actual cleanup transaction.
    const counts = await runRetention(sql, req.user.tid, { manual: true, actorId: req.user.sub });
    if (counts) await cleanupRetentionFiles(sql, store, req.user.tid);
    return { counts };
  });
}
