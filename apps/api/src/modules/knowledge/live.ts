import type { FastifyInstance } from "fastify";
import {
  LiveSearchRequest,
  type KnowledgeDocumentStatus,
  type LiveSearchResult,
  type QueryResult,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { manifestOf } from "../../knowledge/connectors.js";
import { ConnectorCallError, type ConnectorRelay } from "../../knowledge/relay.js";
import { knowledgeEnabled } from "../mentor/access.js";

/** Time each source has to answer. */
const QUERY_TIMEOUT_MS = 15_000;

/**
 * Live search in the sources (ADR 0020), for administrators: each source that can search live does
 * so through its connector, with the connector's access rather than the person's, so it is not
 * offered to anyone else. Hits say whether the portal already has the item.
 */
export async function knowledgeLiveRoutes(app: FastifyInstance, { sql, relay }: { sql: Sql; relay: ConnectorRelay }) {
  const admins = {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };

  app.post("/v1/admin/knowledge/live-search", admins, async (req): Promise<LiveSearchResult> => {
    const body = parseBody(LiveSearchRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const sources = await withTenant(sql, { tenantId }, async (tx) => {
      const rows = await tx<
        { id: string; name: string; connectorId: string; manifest: unknown; connectorType: string }[]
      >`
        select s.id, s.name, s.connector_id, c.manifest, c.connector_type
        from knowledge_sources s join knowledge_connectors c on c.id = s.connector_id
        where c.revoked_at is null and not s.paused ${body.sourceId ? tx`and s.id = ${body.sourceId}` : tx``}
        order by s.name
      `;
      // The query is recorded, as the connector searches with its own access.
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.live_search",
        details: { sources: rows.length, ...(body.sourceId ? { sourceId: body.sourceId } : {}) },
      });
      return rows.filter(
        (r) => manifestOf({ manifest: r.manifest, connectorType: r.connectorType })?.capabilities.query,
      );
    });
    const results = await Promise.all(
      sources.map(async (s) => {
        try {
          const { hits } = await relay.call<QueryResult>(
            s.connectorId,
            "query",
            { sourceId: s.id, q: body.q, limit: body.limit },
            QUERY_TIMEOUT_MS,
          );
          return { sourceId: s.id, name: s.name, hits: hits.slice(0, body.limit ?? 10), error: null, detail: null };
        } catch (err) {
          return {
            sourceId: s.id,
            name: s.name,
            hits: [],
            error: err instanceof HttpError ? err.code : "connector_error",
            // What the connector said, e.g. Microsoft's reason for refusing the sign-in; the
            // portal's own errors (offline, no answer in time) have their own sentence.
            detail: err instanceof ConnectorCallError ? err.message : null,
          };
        }
      }),
    );
    // Whether the portal holds each item already, and how far it got.
    const held = await withTenant(sql, { tenantId }, (tx) =>
      Promise.all(
        results.map(async (r) => {
          const ids = r.hits.map((h) => h.externalId);
          const docs = ids.length
            ? await tx<{ id: string; externalId: string; status: KnowledgeDocumentStatus }[]>`
                select id, external_id, status from knowledge_documents where source_id = ${r.sourceId} and external_id = any(${ids})
              `
            : [];
          const byExternal = new Map(docs.map((d) => [d.externalId, { id: d.id, status: d.status }]));
          return { ...r, hits: r.hits.map((h) => ({ ...h, document: byExternal.get(h.externalId) ?? null })) };
        }),
      ),
    );
    return { sources: held };
  });
}
