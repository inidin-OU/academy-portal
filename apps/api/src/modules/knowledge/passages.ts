import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { KnowledgePassagesQuery, type KnowledgePassagePage } from "@academy/contracts";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { knowledgeEnabled } from "../mentor/access.js";

const IdParams = z.object({ id: z.uuid() });
const PASSAGE_PAGE_SIZE = 200;
/**
 * Whose passages an administrator may read in full: released ones and those under review, both past
 * the people pass. Before it (waiting, being read, held) they may still hold the names it removes.
 */
const PASSAGES_READABLE = new Set(["ready", "review"]);

/** A document's passages for its organisation's administrators (ADR 0017). */
export async function knowledgePassageRoutes(app: FastifyInstance, { sql, keyring }: { sql: Sql; keyring: Keyring }) {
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

  /**
   * A document's passages in full, page by page (ADR 0017): what the portal keeps of it, to check a
   * table row by row instead of the search's excerpts. Reading them is recorded.
   */
  app.get("/v1/admin/knowledge/documents/:id/passages", admins, async (req): Promise<KnowledgePassagePage> => {
    const { id } = IdParams.parse(req.params);
    const { page } = KnowledgePassagesQuery.parse(req.query ?? {});
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [doc] = await tx<{ status: string; total: number }[]>`
          select d.status, (select count(*)::int from knowledge_document_chunks k where k.document_id = d.id) as total
          from knowledge_documents d where d.id = ${id}
        `;
      if (!doc) throw notFound("document");
      if (!PASSAGES_READABLE.has(doc.status))
        throw new HttpError(409, "passages_not_ready", "the passages can be read once the document is analysed");
      const rows = await tx<{ seq: number; heading: string; text: string }[]>`
          select seq, heading, text from knowledge_document_chunks where document_id = ${id}
          order by seq limit ${PASSAGE_PAGE_SIZE} offset ${(page - 1) * PASSAGE_PAGE_SIZE}
        `;
      if (page === 1)
        await audit(tx, { tenantId, actorId, action: "knowledge.passages_read", target: `knowledge_document:${id}` });
      return {
        passages: await Promise.all(
          rows.map(async (r) => ({
            seq: r.seq,
            heading: r.heading,
            text: await keyring.decrypt(tx, tenantId, "knowledge_document_chunks.text", r.text),
          })),
        ),
        total: doc.total,
        page,
        pageSize: PASSAGE_PAGE_SIZE,
      };
    });
  });
}
