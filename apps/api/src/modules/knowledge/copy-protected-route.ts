/** Processes copy-protection decisions and schedules the affected document for analysis. */
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { confirmCopyProtected } from "../../knowledge/copy-protected.js";
import { analyseAgain } from "./requeue-document.js";

const IdParams = z.object({ id: z.uuid() });

/**
 * An administrator confirms that the organisation may use the content of a copy-protected PDF (ADR
 * 0534): recorded with the document and in the audit log, and the document is read again from its
 * source. A person's upload is sent again by its uploader instead (the platform keeps no files).
 */
export function copyProtectedRoute(
  app: FastifyInstance,
  { sql, admins }: { sql: Sql; admins: { preHandler: preHandlerHookHandler[] } },
): void {
  app.post("/v1/admin/knowledge/documents/:id/copy-protected", admins, async (req): Promise<{ status: string }> => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [d] = await tx<{ statusReason: string | null; upload: boolean }[]>`
          select d.status_reason, (d.uploaded_at is not null) as upload from knowledge_documents d where d.id = ${id} for update
        `;
      if (!d) throw notFound("document");
      if (d.statusReason !== "copy_protected")
        throw new HttpError(409, "not_copy_protected", "the document wasn't refused as copy-protected");
      if (d.upload) throw new HttpError(409, "upload_send_again", "an upload is confirmed by sending its file again");
      await confirmCopyProtected(tx, { tenantId, documentId: id, actorId, via: "document" });
      return { status: await analyseAgain(tx, id) };
    });
  });
}
