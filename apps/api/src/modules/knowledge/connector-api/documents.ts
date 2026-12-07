/**
 * The connector API's document routes: a batch of document metadata with the organisation's document limit and
 * who may read each one, and deleting documents the source no longer has.
 */
import type { FastifyInstance } from "fastify";
import { DeleteDocuments, UpsertDocuments, connectorPaths, type UpsertResult } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { parseBody } from "../../../errors.js";
import { storeAccess } from "../../../knowledge/access.js";
import { HELD, knowledgeLimits } from "../../../knowledge/limits.js";
import { upsertListed } from "../listed.js";
import type { ConnectorApiContext } from "./context.js";

/** Registers the metadata batch: new and changed documents, held back beyond the limit, with their readers. */
export function registerDocumentUpserts(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, config, connectorOf, guarded, sourceOf } = ctx;

  app.post(
    connectorPaths.documents(":id"),
    { ...guarded, bodyLimit: 4 * 1024 * 1024 },
    async (req): Promise<UpsertResult> => {
      const c = connectorOf(req);
      const { id } = req.params as { id: string };
      const { documents } = parseBody(UpsertDocuments, req.body);
      const rows = documents.map((d) => ({
        external_id: d.externalId,
        content_type: d.contentType,
        path: d.path,
        link: d.link,
        title: d.title,
        mime: d.mime,
        size: d.size,
        modified_at: d.modifiedAt,
        etag: d.etag,
        restricted: d.restricted,
      }));
      return withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
        await sourceOf(tx, c, id);
        const held = HELD as unknown as string[];
        const heldBefore = new Set(
          (
            await tx<{ externalId: string }[]>`
            select external_id from knowledge_documents where source_id = ${id} and external_id = any(${documents.map((d) => d.externalId)}) and status = any(${held})
          `
          ).map((r) => r.externalId),
        );
        const out = await upsertListed(tx, c.tenantId, id, rows);
        // Beyond the organisation's document limit (ADR 0022), items new to the portal wait, marked; with
        // an empty etag they are offered again on the next sync (when the limit may have been raised).
        const { documents: limit } = await knowledgeLimits(tx, c.tenantId, config.knowledge.limits);
        const [count] = await tx<
          { n: number }[]
        >`select count(*)::int as n from knowledge_documents where status = any(${held})`;
        const over = (count?.n ?? 0) - limit;
        if (over > 0) {
          const waiting = out
            .filter((r) => r.status === "awaiting_content" && !heldBefore.has(r.externalId))
            .slice(-over);
          if (waiting.length) {
            await tx`
            update knowledge_documents set status = 'skipped', status_reason = 'limit_documents', etag = '', updated_at = now()
            where id = any(${waiting.map((r) => r.id)})
          `;
            for (const r of waiting) Object.assign(r, { status: "skipped", statusReason: "limit_documents" });
          }
        }
        // Who may read them, where the connector says (ADR 0020).
        const byExternal = new Map(out.map((r) => [r.externalId, r.id]));
        await storeAccess(
          tx,
          c.tenantId,
          documents
            .filter((d) => d.access !== undefined)
            .map((d) => ({ documentId: byExternal.get(d.externalId)!, access: d.access ?? null })),
        );
        return {
          needContent: out.filter((r) => r.status === "awaiting_content").map((r) => r.externalId),
          skipped: out
            .filter((r) => r.statusReason === "content_type_unsupported")
            .map((r) => ({ externalId: r.externalId, reason: "content_type_unsupported" as const })),
        };
      });
    },
  );
}

/** Registers deleting a source's documents by their external ids. */
export function registerDocumentDeletes(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { sql, connectorOf, guarded, sourceOf } = ctx;

  app.post(connectorPaths.deleteDocuments(":id"), guarded, async (req) => {
    const c = connectorOf(req);
    const { id } = req.params as { id: string };
    const { externalIds } = parseBody(DeleteDocuments, req.body);
    const deleted = await withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
      await sourceOf(tx, c, id);
      const r = await tx`delete from knowledge_documents where source_id = ${id} and external_id = any(${externalIds})`;
      return r.count;
    });
    return { deleted };
  });
}
