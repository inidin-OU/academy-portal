/** What became of uploads (the list, taking one back) and the quarantine where administrators decide them. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  DecideKnowledgeUpload,
  ANALYSIS_ONLY_DAYS,
  type KnowledgeHeldUploadView,
  type KnowledgeUploadView,
} from "@academy/contracts";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { tellUploader, uploaderOf, uploads, uploadView } from "../../knowledge/uploads.js";
import { IdParams, type UploadContext } from "./upload-shared.js";

const F_TEXT = "knowledge_document_chunks.text";
const ListQuery = z.object({
  ids: z
    .string()
    .max(40 * 200)
    .optional(),
  mine: z.enum(["1", "true"]).optional(),
});
/** Passages an administrator sees of a held upload before deciding. */
const SHOWN_PASSAGES = 60;

/** The uploads a person sees, and taking one back or deleting it. */
export function registerUploadList(app: FastifyInstance, { staff, isAdmin, tenant }: UploadContext) {
  // What became of uploads: a trainer sees their own, an administrator everyone's.
  app.get("/v1/knowledge/uploads", staff, async (req): Promise<{ uploads: KnowledgeUploadView[] }> => {
    const q = ListQuery.parse(req.query);
    const ids = q.ids
      ? q.ids
          .split(",")
          .filter((s) => z.uuid().safeParse(s).success)
          .slice(0, 200)
      : undefined;
    const by = !isAdmin(req) || q.mine ? req.user.sub : undefined;
    return { uploads: (await tenant(req, (tx) => uploads(tx, { by, ids }))).map(uploadView) };
  });

  // An uploader takes back their upload while it waits; an administrator deletes any.
  app.delete("/v1/knowledge/uploads/:id", staff, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    await tenant(req, async (tx) => {
      const [doc] = await uploads(tx, { ids: [id] });
      if (!doc || (!isAdmin(req) && doc.uploadedById !== actorId)) throw notFound("upload");
      if (!isAdmin(req) && !doc.held)
        throw new HttpError(
          409,
          "upload_approved",
          "an approved upload is the organisation's: an administrator deletes it",
        );
      await tx`delete from knowledge_documents where id = ${id}`;
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.upload_deleted",
        target: `knowledge_document:${id}`,
        details: { title: doc.title, path: doc.path },
      });
    });
    return reply.status(204).send();
  });
}

/** The held uploads, one with its first passages, and an administrator's decision on it. */
export function registerQuarantine(app: FastifyInstance, { keyring, admins, tenant, mailDeps }: UploadContext) {
  app.get("/v1/admin/knowledge/uploads/held", admins, async (req): Promise<{ uploads: KnowledgeUploadView[] }> => ({
    uploads: (await tenant(req, (tx) => uploads(tx, { held: true }))).map(uploadView),
  }));

  app.get("/v1/admin/knowledge/uploads/:id/held", admins, async (req): Promise<{ upload: KnowledgeHeldUploadView }> => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    return {
      upload: await tenant(req, async (tx) => {
        const [doc] = await uploads(tx, { ids: [id], held: true });
        if (!doc) throw notFound("upload");
        const rows = await tx<{ heading: string; text: string }[]>`
          select heading, text from knowledge_document_chunks where document_id = ${id} order by seq limit ${SHOWN_PASSAGES + 1}
        `;
        const passages = [];
        for (const r of rows.slice(0, SHOWN_PASSAGES))
          passages.push({ heading: r.heading, text: await keyring.decryptOr(tx, tenantId, F_TEXT, r.text, "") });
        return { ...uploadView(doc), declaration: doc.declaration, passages, more: rows.length > SHOWN_PASSAGES };
      }),
    };
  });

  app.post(
    "/v1/admin/knowledge/uploads/:id/decision",
    admins,
    async (req): Promise<{ upload: KnowledgeUploadView | null }> => {
      const { id } = IdParams.parse(req.params);
      const body = parseBody(DecideKnowledgeUpload, req.body);
      const { tid: tenantId, sub: actorId } = req.user;
      const { upload, tell, title } = await tenant(req, async (tx) => {
        const [doc] = await uploads(tx, { ids: [id], held: true });
        if (!doc) throw notFound("upload");
        if (doc.status === "awaiting_content" || doc.status === "processing")
          throw new HttpError(409, "upload_not_read", "the file is still being read");
        const tell = await uploaderOf(tx, doc.uploadedById);
        if (body.decision === "reject") {
          await tx`delete from knowledge_documents where id = ${id}`;
          await audit(tx, {
            tenantId,
            actorId,
            action: "knowledge.upload_rejected",
            target: `knowledge_document:${id}`,
            details: { title: doc.title, note: body.note ?? null },
          });
          return { upload: null, tell, title: doc.title };
        }
        // Approved: analysed like any document from now on, and its text stays as its uploader declared.
        await tx`
        update knowledge_documents set held = false,
          status = case when status = 'quarantined' then 'pending' else status end, run_after = now(),
          expires_at = case when origin = 'licensed_analysis' then coalesce(uploaded_at, now()) + ${`${ANALYSIS_ONLY_DAYS} days`}::interval end,
          updated_at = now()
        where id = ${id}
      `;
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.upload_approved",
          target: `knowledge_document:${id}`,
          details: { title: doc.title, note: body.note ?? null },
        });
        return { upload: uploadView((await uploads(tx, { ids: [id] }))[0]!), tell, title: doc.title };
      });
      if (tell) await tellUploader(mailDeps, tell, title, body.decision === "approve" ? "approved" : "rejected");
      return { upload };
    },
  );
}
