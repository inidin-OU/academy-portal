import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { KnowledgeValidityRequest } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { knowledgeEnabled } from "../mentor/access.js";

const IdParams = z.object({ id: z.uuid() });

/**
 * A person confirms or corrects a document's version and validity (ADR 0512): until then they are
 * the analysis' proposal and decide nothing. The confirmation holds for the current content; new
 * content makes the values a proposal again. Near-duplicates are decided again when the document is
 * compared anew.
 */
export async function knowledgeValidityRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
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

  app.post("/v1/admin/knowledge/documents/:id/validity", admins, async (req): Promise<{ validityConfirmed: true }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(KnowledgeValidityRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [d] = await tx<{ status: string; contentHash: string | null }[]>`
        select status, content_hash from knowledge_documents where id = ${id} for update
      `;
      if (!d) throw notFound("document");
      if (!d.contentHash || !["ready", "review"].includes(d.status))
        throw new HttpError(409, "not_analysed", "the document hasn't been analysed yet");
      await tx`
        update knowledge_documents set valid_from = ${body.validFrom}::date, valid_until = ${body.validUntil}::date,
          doc_version = ${body.version || null}, validity_confirmed_at = now(), validity_confirmed_by = ${actorId},
          validity_confirmed_hash = content_hash, updated_at = now()
        where id = ${id}
      `;
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.document_validity",
        target: `knowledge_document:${id}`,
        details: { ...body, contentHash: d.contentHash },
      });
      return { validityConfirmed: true };
    });
  });
}
