/**
 * The knowledge admin routes for connectors: the catalogue, listing and creating connectors, changing their
 * settings, renewing their token, shutting them out, deleting them, and trying settings or browsing through them.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  BrowseParams,
  CreateKnowledgeConnector,
  UpdateKnowledgeConnector,
  closeCodes,
  type BrowseResult,
  type ConnectorCatalogEntry,
  type KnowledgeConnectorCreated,
  type KnowledgeConnectorView,
  type TestResult,
} from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { CATALOG } from "../../../knowledge/catalog.js";
import {
  catalogEntry,
  connectorColumns,
  connectorView,
  hashConnectorToken,
  newConnectorToken,
  openSecrets,
  sealSecrets,
  splitConnectorSettings,
  tokenPrefix,
  type ConnectorRow,
} from "../../../knowledge/connectors.js";
import { IdParams, type KnowledgeRouteContext } from "./context.js";

const TestRequest = z.object({ settings: z.record(z.string(), z.unknown()).default({}) });

/** Registers the connector catalogue, the list of connectors and creating one with its first token. */
export function registerConnectorList(app: FastifyInstance, ctx: KnowledgeRouteContext) {
  const { sql, keyring, config, relay, admins, jsonOrNull, loadConnector, view } = ctx;
  app.get(
    "/v1/admin/knowledge/catalog",
    admins,
    async (): Promise<{ catalog: ConnectorCatalogEntry[]; hosting: boolean }> => ({
      catalog: CATALOG,
      // The portal runs connectors only with a connector host set up.
      hosting: config.knowledge.hostSecret !== null,
    }),
  );

  // ── Connectors ──────────────────────────────────────────────────────────

  app.get("/v1/admin/knowledge/connectors", admins, async (req): Promise<{ connectors: KnowledgeConnectorView[] }> => {
    const tenantId = req.user.tid;
    return withTenant(sql, { tenantId }, async (tx) => {
      // Connectors made for the HR connection (ADR 0063) are kept there.
      const rows = await tx<
        ConnectorRow[]
      >`select ${connectorColumns(tx)} from knowledge_connectors c where not c.for_people and not c.for_uploads order by c.created_at`;
      const online = await relay.online(rows.map((r) => r.id));
      return {
        connectors: await Promise.all(rows.map((r) => connectorView(tx, keyring, tenantId, r, online.has(r.id)))),
      };
    });
  });

  app.post("/v1/admin/knowledge/connectors", admins, async (req, reply): Promise<KnowledgeConnectorCreated> => {
    const body = parseBody(CreateKnowledgeConnector, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const entry = catalogEntry(body.type);
    if (body.mode === "hosted" && (!entry?.hostable || !config.knowledge.hostSecret)) {
      throw new HttpError(
        409,
        "connector_not_hostable",
        "the portal can't run this connector; install it where your sources are",
      );
    }
    // A connector the portal doesn't know describes itself when it connects; its settings come then.
    const split = entry
      ? splitConnectorSettings(entry.manifest, body.mode, body.settings, { settings: {}, secrets: {} })
      : Object.keys(body.settings).length
        ? (() => {
            throw new HttpError(400, "settings_invalid", "settings can be set once the connector has connected");
          })()
        : { settings: {}, secrets: {} };
    const token = newConnectorToken(config.cell.id);
    const created = await withTenant(sql, { tenantId }, async (tx) => {
      const id = randomUUID();
      const sealed = await sealSecrets(tx, keyring, tenantId, split.secrets);
      await tx`
        insert into knowledge_connectors (id, tenant_id, name, mode, connector_type, manifest, settings, secrets, token_hash, token_prefix, created_by)
        values (${id}, ${tenantId}, ${body.name}, ${body.mode}, ${body.type}, null, ${tx.json(split.settings)},
                ${jsonOrNull(tx, sealed)}, ${hashConnectorToken(token)}, ${tokenPrefix(token)}, ${actorId})
      `;
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.connector_created",
        target: `knowledge_connector:${id}`,
        details: { type: body.type, mode: body.mode },
      });
      return view(tx, tenantId, await loadConnector(tx, id));
    });
    reply.status(201);
    return { connector: created, token };
  });
}

/** Registers changing a connector's name and settings and renewing its token. */
export function registerConnectorChanges(app: FastifyInstance, ctx: KnowledgeRouteContext) {
  const { sql, keyring, config, relay, admins, jsonOrNull, loadConnector, view, needManifest } = ctx;
  app.patch(
    "/v1/admin/knowledge/connectors/:id",
    admins,
    async (req): Promise<{ connector: KnowledgeConnectorView }> => {
      const { id } = IdParams.parse(req.params);
      const body = parseBody(UpdateKnowledgeConnector, req.body);
      const { tid: tenantId, sub: actorId } = req.user;
      const connector = await withTenant(sql, { tenantId }, async (tx) => {
        const row = await loadConnector(tx, id);
        if (body.settings) {
          const split = splitConnectorSettings(needManifest(row), row.mode, body.settings, {
            settings: row.settings,
            secrets: await openSecrets(tx, keyring, tenantId, row.secrets),
          });
          const sealed = await sealSecrets(tx, keyring, tenantId, split.secrets);
          await tx`
          update knowledge_connectors set settings = ${tx.json(split.settings)}, secrets = ${jsonOrNull(tx, sealed)}, updated_at = now()
          where id = ${id}
        `;
        }
        if (body.name)
          await tx`update knowledge_connectors set name = ${body.name}, updated_at = now() where id = ${id}`;
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.connector_updated",
          target: `knowledge_connector:${id}`,
          details: { settings: body.settings !== undefined },
        });
        return view(tx, tenantId, await loadConnector(tx, id));
      });
      await relay.notify(id, { op: "notify", event: "configChanged" });
      return { connector };
    },
  );

  app.post("/v1/admin/knowledge/connectors/:id/token", admins, async (req): Promise<KnowledgeConnectorCreated> => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    const token = newConnectorToken(config.cell.id);
    const connector = await withTenant(sql, { tenantId }, async (tx) => {
      await loadConnector(tx, id);
      await tx`update knowledge_connectors set token_hash = ${hashConnectorToken(token)}, token_prefix = ${tokenPrefix(token)}, revoked_at = null, updated_at = now() where id = ${id}`;
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.connector_token_renewed",
        target: `knowledge_connector:${id}`,
      });
      return view(tx, tenantId, await loadConnector(tx, id));
    });
    // The old token's channel goes; the connector comes back with the new one.
    await relay.disconnect(id, closeCodes.revoked, "token renewed");
    return { connector, token };
  });
}

/** Registers shutting a connector out, deleting it, and trying settings or browsing through it live. */
export function registerConnectorControl(app: FastifyInstance, ctx: KnowledgeRouteContext) {
  const { sql, keyring, relay, admins, loadConnector, view, needManifest } = ctx;
  app.post(
    "/v1/admin/knowledge/connectors/:id/revoke",
    admins,
    async (req): Promise<{ connector: KnowledgeConnectorView }> => {
      const { id } = IdParams.parse(req.params);
      const { tid: tenantId, sub: actorId } = req.user;
      const connector = await withTenant(sql, { tenantId }, async (tx) => {
        await loadConnector(tx, id);
        await tx`update knowledge_connectors set revoked_at = coalesce(revoked_at, now()), updated_at = now() where id = ${id}`;
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.connector_revoked",
          target: `knowledge_connector:${id}`,
        });
        return view(tx, tenantId, await loadConnector(tx, id));
      });
      await relay.disconnect(id, closeCodes.revoked, "shut out by an administrator");
      return { connector };
    },
  );

  /** Deletes the connector, its sources and everything derived from them. */
  app.delete("/v1/admin/knowledge/connectors/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    await withTenant(sql, { tenantId }, async (tx) => {
      await loadConnector(tx, id);
      await tx`delete from knowledge_connectors where id = ${id}`;
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.connector_deleted",
        target: `knowledge_connector:${id}`,
      });
    });
    await relay.disconnect(id, closeCodes.revoked, "deleted by an administrator");
    return { ok: true };
  });

  /** Asks the connector to try settings (the stored ones, with changes typed in the form). */
  app.post("/v1/admin/knowledge/connectors/:id/test", admins, async (req): Promise<TestResult> => {
    const { id } = IdParams.parse(req.params);
    const { settings } = parseBody(TestRequest, req.body);
    const tenantId = req.user.tid;
    const merged = await withTenant(sql, { tenantId }, async (tx) => {
      const row = await loadConnector(tx, id);
      const secrets = await openSecrets(tx, keyring, tenantId, row.secrets);
      const typed = Object.fromEntries(
        Object.entries(settings).filter(([, v]) => v !== "" && v !== null && v !== undefined),
      );
      return { ...row.settings, ...secrets, ...typed };
    });
    return relay.call<TestResult>(id, "test", { settings: merged });
  });

  /** Lists a place in the source live, to pick a path field's value. */
  app.post("/v1/admin/knowledge/connectors/:id/browse", admins, async (req): Promise<BrowseResult> => {
    const { id } = IdParams.parse(req.params);
    const params = BrowseParams.parse(req.body ?? {});
    const row = await withTenant(sql, { tenantId: req.user.tid }, (tx) => loadConnector(tx, id));
    const manifest = needManifest(row);
    if (!manifest.capabilities.browse)
      throw new HttpError(409, "not_supported", "this connector can't browse its source");
    if (!manifest.sourceSettings.some((f) => f.key === params.field && f.browse))
      throw new HttpError(400, "settings_invalid", "that field can't be browsed");
    return relay.call<BrowseResult>(id, "browse", params);
  });
}
