/**
 * The knowledge admin routes for sources: listing, creating, changing and deleting them, and a document's original
 * fetched live through its connector, with the media types a browser may show.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  CreateKnowledgeSource,
  UpdateKnowledgeSource,
  type KnowledgeSourceView,
  type SettingValue,
} from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import {
  checkSourceSettings,
  manifestOf,
  setKitTopics,
  sourceColumns,
  sourceView,
  type SourceRow,
} from "../../../knowledge/connectors.js";
import { fetchKeys } from "../connector-api.js";
import { IdParams, type KnowledgeRouteContext } from "./context.js";

/** Settings in a stable form, to tell whether an update changed them. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );

/** Registers listing, creating and changing sources. */
export function registerSourceEdits(app: FastifyInstance, ctx: KnowledgeRouteContext) {
  const { sql, relay, admins, loadConnector, needManifest, loadSource, checkClasses, setClasses } = ctx;
  // ── Sources ─────────────────────────────────────────────────────────────

  app.get("/v1/admin/knowledge/sources", admins, async (req): Promise<{ sources: KnowledgeSourceView[] }> => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<SourceRow[]>`
      select ${sourceColumns(tx)} from knowledge_sources s
      -- Upload areas have a list of their own (ADR 0400).
      where not exists (select 1 from knowledge_connectors c where c.id = s.connector_id and c.for_uploads)
      order by s.created_at
    `,
    );
    return { sources: rows.map(sourceView) };
  });

  app.post("/v1/admin/knowledge/sources", admins, async (req, reply): Promise<{ source: KnowledgeSourceView }> => {
    const body = parseBody(CreateKnowledgeSource, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const source = await withTenant(sql, { tenantId }, async (tx) => {
      const connector = await loadConnector(tx, body.connectorId);
      const settings = checkSourceSettings(needManifest(connector), body.settings);
      await checkClasses(tx, body.audience.classIds);
      const id = randomUUID();
      await tx`
        insert into knowledge_sources (id, tenant_id, connector_id, name, settings, content_policy, audience_all, sync_every, paused, sync_requested_at, created_by)
        values (${id}, ${tenantId}, ${body.connectorId}, ${body.name}, ${tx.json(settings)}, ${body.contentPolicy}, ${body.audience.all},
                make_interval(hours => ${body.syncEveryHours}), ${body.paused}, now(), ${actorId})
      `;
      await setClasses(tx, tenantId, id, body.audience.classIds);
      await setKitTopics(tx, sql, tenantId, { sourceId: id, topicIds: body.kitTopicIds, actorId });
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.source_created",
        target: `knowledge_source:${id}`,
        details: { connector: body.connectorId },
      });
      return loadSource(tx, id);
    });
    await relay.notify(body.connectorId, { op: "notify", event: "configChanged" });
    reply.status(201);
    return { source: sourceView(source) };
  });

  app.patch("/v1/admin/knowledge/sources/:id", admins, async (req): Promise<{ source: KnowledgeSourceView }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateKnowledgeSource, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const source = await withTenant(sql, { tenantId }, async (tx) => {
      const current = await loadSource(tx, id);
      let settings: Record<string, SettingValue> | undefined;
      if (body.settings)
        settings = checkSourceSettings(needManifest(await loadConnector(tx, current.connectorId)), body.settings);
      if (body.audience) await checkClasses(tx, body.audience.classIds);
      // Another folder or file filter: the connector's cursor only knows what changed since, so files the
      // new settings take in would never come. The next sync, started now, reads the whole source again.
      const changed = settings !== undefined && stable(settings) !== stable(current.settings);
      await tx`
        update knowledge_sources set
          name = coalesce(${body.name ?? null}, name),
          settings = coalesce(${settings ? tx.json(settings) : null}, settings),
          cursor = case when ${changed} then null else cursor end,
          sync_requested_at = case when ${changed} then now() else sync_requested_at end,
          content_policy = coalesce(${body.contentPolicy ?? null}, content_policy),
          audience_all = coalesce(${body.audience?.all ?? null}, audience_all),
          sync_every = coalesce(make_interval(hours => ${body.syncEveryHours ?? null}::int), sync_every),
          paused = coalesce(${body.paused ?? null}, paused),
          updated_at = now()
        where id = ${id}
      `;
      if (body.audience) await setClasses(tx, tenantId, id, body.audience.classIds);
      if (body.kitTopicIds)
        await setKitTopics(tx, sql, tenantId, { sourceId: id, topicIds: body.kitTopicIds, actorId });
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.source_updated",
        target: `knowledge_source:${id}`,
        ...(changed ? { details: { settings: true, fullSync: true } } : {}),
      });
      return loadSource(tx, id);
    });
    await relay.notify(source.connectorId, { op: "notify", event: "configChanged" });
    return { source: sourceView(source) };
  });
}

/** Registers deleting a source and fetching a document's original live through its connector. */
export function registerSourceRemovalAndOriginals(app: FastifyInstance, ctx: KnowledgeRouteContext) {
  const { sql, redis, relay, admins, loadConnector, loadSource } = ctx;
  /** Deletes the source and everything derived from it. */
  app.delete("/v1/admin/knowledge/sources/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    const source = await withTenant(sql, { tenantId }, async (tx) => {
      const s = await loadSource(tx, id);
      await tx`delete from knowledge_sources where id = ${id}`;
      await audit(tx, { tenantId, actorId, action: "knowledge.source_deleted", target: `knowledge_source:${id}` });
      return s;
    });
    await relay.notify(source.connectorId, { op: "notify", event: "configChanged" });
    return { ok: true };
  });

  /** A document's original, fetched live through its connector and passed on, not kept. */
  app.get("/v1/admin/knowledge/documents/:id/original", admins, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    const doc = await withTenant(sql, { tenantId }, async (tx) => {
      const [d] = await tx<
        { externalId: string; sourceId: string; connectorId: string; title: string; path: string }[]
      >`
        select d.external_id, d.source_id, s.connector_id, d.title, d.path from knowledge_documents d join knowledge_sources s on s.id = d.source_id where d.id = ${id}
      `;
      if (!d) throw notFound("document");
      const manifest = manifestOf(await loadConnector(tx, d.connectorId));
      if (!manifest?.capabilities.fetch)
        throw new HttpError(409, "not_supported", "this connector can't fetch originals; open it in its source");
      await audit(tx, { tenantId, actorId, action: "knowledge.original_viewed", target: `knowledge_document:${id}` });
      return d;
    });
    const requestId = randomUUID();
    const keys = fetchKeys(requestId);
    await redis.set(keys.wait, doc.connectorId, "EX", 120);
    try {
      await relay.call(
        doc.connectorId,
        "fetch",
        { sourceId: doc.sourceId, externalId: doc.externalId, requestId },
        60_000,
      );
      const [data, type] = await Promise.all([redis.getBuffer(keys.data), redis.get(keys.type)]);
      if (!data) throw new HttpError(502, "connector_fetch_failed", "the connector didn't deliver the original");
      const name = (doc.path.split(/[\\/]/).pop() || doc.title).replace(/["\r\n]/g, "");
      // The type comes from the connector, the content from whoever may write to the source: only
      // types that can't run script are shown, everything else is a download.
      const shown = viewableType(type);
      return reply
        .header("content-type", shown ?? "application/octet-stream")
        .header(
          "content-disposition",
          `${shown ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        )
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", "sandbox")
        .send(data);
    } finally {
      await redis.del(keys.wait, keys.data, keys.type);
    }
  });
}

/** Media types a browser shows without running anything in them. */
const VIEWABLE = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"]);

/** The type to show an original as, or null to send it as a download. */
export function viewableType(type: string | null | undefined): string | null {
  const base = type?.split(";")[0]!.trim().toLowerCase();
  if (!base || !VIEWABLE.has(base)) return null;
  return base === "text/plain" ? "text/plain; charset=utf-8" : base;
}
