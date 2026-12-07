/**
 * The knowledge admin routes: the organisation's switch for knowledge sources and a source's sync route here,
 * connectors and sources in parts under routes/, registered in this order on one app and sharing one context built
 * per registration.
 */
import type { FastifyInstance, RouteShorthandOptions } from "fastify";
import { z } from "zod";
import { KnowledgeActivationRequest, type KnowledgeSettingsView } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { knowledgeLimits, knowledgeUsage } from "../../knowledge/limits.js";
import type { SourceRow } from "../../knowledge/connectors.js";
import type { ConnectorRelay } from "../../knowledge/relay.js";
import { IdParams, knowledgeContext, type KnowledgeRouteContext, type KnowledgeRouteDeps } from "./routes/context.js";
import { registerConnectorChanges, registerConnectorControl, registerConnectorList } from "./routes/connectors.js";
import { registerSourceEdits, registerSourceRemovalAndOriginals } from "./routes/sources.js";

export { viewableType } from "./routes/sources.js";

/** A sync now; `full` reads the whole source again instead of only what changed since the last run. */
const SyncRequest = z.object({ full: z.boolean().default(false) });

/** Organisation administrators manage connectors and their sources (ADR 0016). */
export async function knowledgeRoutes(app: FastifyInstance, deps: KnowledgeRouteDeps) {
  const ctx = knowledgeContext(app, deps);
  registerKnowledgeSettings(app, ctx);
  registerConnectorList(app, ctx);
  registerConnectorChanges(app, ctx);
  registerConnectorControl(app, ctx);
  registerSourceEdits(app, ctx);
  syncRoute(app, ctx.admins, { sql: ctx.sql, relay: ctx.relay, loadSource: ctx.loadSource });
  registerSourceRemovalAndOriginals(app, ctx);
}

/** Registers the organisation's knowledge settings: reading them, and switching knowledge sources on or off. */
function registerKnowledgeSettings(app: FastifyInstance, { sql, config }: KnowledgeRouteContext) {
  // Whether knowledge sources are allowed and on, with the limits (ADR 0022): readable while off.
  const settingsAdmins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const settings = (tenantId: string): Promise<KnowledgeSettingsView> =>
    withTenant(sql, { tenantId }, async (tx) => {
      const [t] = await tx<
        { allowed: boolean; active: boolean }[]
      >`select knowledge_allowed as allowed, knowledge_sources as active from tenants where id = ${tenantId}`;
      return {
        allowed: t?.allowed ?? false,
        active: t?.active ?? false,
        limits: await knowledgeLimits(tx, tenantId, config.knowledge.limits),
        usage: await knowledgeUsage(tx),
      };
    });

  app.get("/v1/knowledge/settings", settingsAdmins, async (req): Promise<KnowledgeSettingsView> =>
    settings(req.user.tid),
  );

  /**
   * The organisation's administrators switch knowledge sources on (once the platform allows them) or off. Off
   * keeps what was processed.
   */
  app.put("/v1/knowledge/settings", settingsAdmins, async (req): Promise<KnowledgeSettingsView> => {
    const { active } = parseBody(KnowledgeActivationRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    // Only while allowed, in one statement (the platform may withdraw at the same time). The app's
    // tenant role can't write tenants, like the other organisation switches.
    const [t] = await sql<{ id: string }[]>`
      update tenants set knowledge_sources = ${active} where id = ${tenantId} and (knowledge_allowed or not ${active}) returning id
    `;
    if (!t)
      throw new HttpError(
        409,
        "knowledge_not_allowed",
        "the platform hasn't allowed knowledge sources for your organisation",
      );
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, {
        tenantId,
        actorId,
        action: active ? "knowledge.switched_on" : "knowledge.switched_off",
        target: `tenant:${tenantId}`,
      }),
    );
    return settings(tenantId);
  });
}

/**
 * A sync now, at the administrator's request; `full` reads the whole source again instead of only
 * what changed since the last run (its cursor is dropped), e.g. for files an earlier filter left out.
 */
function syncRoute(
  app: FastifyInstance,
  admins: RouteShorthandOptions,
  {
    sql,
    relay,
    loadSource,
  }: { sql: Sql; relay: ConnectorRelay; loadSource: (tx: Tx, id: string) => Promise<SourceRow> },
) {
  app.post("/v1/admin/knowledge/sources/:id/sync", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { full } = parseBody(SyncRequest, req.body ?? {});
    const { tid: tenantId, sub: actorId } = req.user;
    const source = await withTenant(sql, { tenantId }, async (tx) => {
      const s = await loadSource(tx, id);
      await tx`
        update knowledge_sources set sync_requested_at = now(), cursor = case when ${full} then null else cursor end, updated_at = now()
        where id = ${id}
      `;
      if (full)
        await audit(tx, { tenantId, actorId, action: "knowledge.source_full_sync", target: `knowledge_source:${id}` });
      return s;
    });
    await relay.notify(source.connectorId, { op: "notify", event: "syncNow", sourceId: id });
    return { ok: true };
  });
}
