/**
 * Uploaded files in an organisation's knowledge (ADR 0400). Administrators keep the upload areas and
 * decide trainers' uploads; trainers and administrators upload, a file or a folder at a time, each
 * file announced with the rights its uploader declares, then its bytes. Learners upload nothing.
 * Uploading is a person's step in the web app: never through MCP, an agent or an access token.
 * The routes are registered in parts on one app, sharing one context built per registration.
 */
import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  ANALYSIS_ONLY_DAYS,
  QUARANTINE_DAYS,
  StartKnowledgeUpload,
  can,
  type KnowledgeUploadView,
} from "@academy/contracts";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Mailer } from "../../mail/mailer.js";
import { confirmCopyProtected } from "../../knowledge/copy-protected.js";
import { extensionOf } from "../../knowledge/docling.js";
import { fileLimits, maxBytesFor } from "../../knowledge/file-check.js";
import type { KnowledgeIntake } from "../../knowledge/intake.js";
import { HELD, knowledgeLimits } from "../../knowledge/limits.js";
import { readable } from "../../knowledge/receive.js";
import { uploadContentRoutes } from "./upload-content.js";
import { uploadArea, uploads, uploadView } from "../../knowledge/uploads.js";
import { knowledgeEnabled } from "../mentor/access.js";
import type { UploadContext } from "./upload-shared.js";
import { registerUploadAreas } from "./upload-areas.js";
import { registerQuarantine, registerUploadList } from "./upload-review.js";

interface Deps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  intake: KnowledgeIntake;
  mailer: Mailer;
  log: { warn(obj: unknown, msg?: string): void };
}

/** A new document must stay within the organisation's documents (ADR 0022). */
async function withinDocumentLimit(tx: Tx, tenantId: string, config: Config): Promise<void> {
  const { documents } = await knowledgeLimits(tx, tenantId, config.knowledge.limits);
  const [count] = await tx<
    { n: number }[]
  >`select count(*)::int as n from knowledge_documents where status = any(${HELD as unknown as string[]})`;
  if ((count?.n ?? 0) >= documents)
    throw new HttpError(409, "limit_reached", "the organisation's documents are at their limit");
}

/** One file of an upload announced: its size and type checked, its declaration on record, before its bytes. */
function registerUploadStart(app: FastifyInstance, { sql, config, intake, uploaders, isAdmin, tenant }: UploadContext) {
  app.post("/v1/knowledge/uploads", uploaders, async (req, reply): Promise<{ upload: KnowledgeUploadView }> => {
    const body = parseBody(StartKnowledgeUpload, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const limits = await fileLimits(sql, config.knowledge.maxFileBytes);
    const max = maxBytesFor(extensionOf(body.path), limits);
    if (body.size > max)
      throw new HttpError(413, "too_large", `the file is larger than ${Math.round(max / 1048576)} MB`);
    if (body.batch && (body.batch.files > limits.maxBatchFiles || body.batch.bytes > limits.maxBatchMb * 1048576)) {
      throw new HttpError(
        413,
        "batch_too_large",
        `one upload takes at most ${limits.maxBatchFiles} files and ${limits.maxBatchMb} MB`,
      );
    }
    const name = body.path.split("/").pop()!;
    if (!readable(extensionOf(name), intake.readsFiles))
      throw new HttpError(415, "file_type_unsupported", `the portal doesn't read .${extensionOf(name) || "?"} files`);
    // A trainer's upload waits for an administrator; an administrator's is read and used at once.
    const held = !isAdmin(req);
    const upload = await tenant(req, async (tx) => {
      const area = await uploadArea(tx, body.areaId);
      if (!area) throw notFound("upload area");
      const [existing] = await tx<{ id: string; uploadedBy: string | null }[]>`
        select id, uploaded_by from knowledge_documents where source_id = ${area.id} and external_id = ${body.path} for update
      `;
      // A new version replaces what was read before; a trainer replaces only their own uploads.
      if (existing && held && existing.uploadedBy !== actorId)
        throw new HttpError(409, "upload_exists", "a file of this name is already there: an administrator replaces it");
      if (!existing) await withinDocumentLimit(tx, tenantId, config);
      const declaration = body.origin === "licensed_analysis" ? null : body.declaration!;
      const proof = body.origin === "licensed_permanent" ? body.licenceProof! : null;
      // Uploaded again on purpose: read again, also a document that was to be skipped (ADR 0494).
      const [row] = await tx<{ id: string }[]>`
        insert into knowledge_documents (tenant_id, source_id, external_id, content_type, path, title, size, modified_at, etag, status,
          origin, licence_proof, declaration, uploaded_by, uploaded_at, held, expires_at)
        values (${tenantId}, ${area.id}, ${body.path}, 'document', ${body.path}, ${name}, ${body.size}, now(), '', 'awaiting_content',
          ${body.origin}, ${proof}, ${declaration}, ${actorId}, now(), ${held},
          case when ${held} then now() + ${`${QUARANTINE_DAYS} days`}::interval when ${body.origin} = 'licensed_analysis' then now() + ${`${ANALYSIS_ONLY_DAYS} days`}::interval end)
        on conflict (source_id, external_id) do update set
          title = excluded.title, size = excluded.size, modified_at = now(), etag = '', status = 'awaiting_content', status_reason = null, handling = case when knowledge_documents.handling = 'skip' then 'auto' else knowledge_documents.handling end,
          origin = excluded.origin, licence_proof = excluded.licence_proof, declaration = excluded.declaration,
          uploaded_by = excluded.uploaded_by, uploaded_at = now(), held = excluded.held, expires_at = excluded.expires_at, updated_at = now()
        returning id
      `;
      if (body.copyProtected) await confirmCopyProtected(tx, { tenantId, documentId: row!.id, actorId, via: "upload" });
      // The declaration on record: who, when, what they said the material is, as they saw it (ADR 0400).
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.upload_declared",
        target: `knowledge_document:${row!.id}`,
        details: {
          area: area.name,
          path: body.path,
          size: body.size,
          origin: body.origin,
          declaration,
          licenceProof: proof,
          held,
          newVersion: Boolean(existing),
        },
      });
      return uploadView((await uploads(tx, { ids: [row!.id] }))[0]!);
    });
    return reply.status(201).send({ upload });
  });
}

/** Registers the knowledge upload routes on `app`, in this order, with one context built per registration. */
export async function knowledgeUploadRoutes(app: FastifyInstance, { sql, keyring, config, intake, mailer, log }: Deps) {
  const enabled = async (req: FastifyRequest) => {
    if (!(await knowledgeEnabled(sql, req.user.tid)))
      throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
  };
  const inPerson = async (req: FastifyRequest) => {
    if (req.user.via === "access_token" || req.user.scp)
      throw new HttpError(
        403,
        "upload_in_person",
        "files are uploaded by a person in the web app, signed in: not by an agent or an access token",
      );
  };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg"), enabled] };
  const staff = { preHandler: [app.authenticate, requirePermission("manageOrg", "teach"), enabled] };
  const uploaders = { preHandler: [app.authenticate, requirePermission("manageOrg", "teach"), enabled, inPerson] };
  const isAdmin = (req: FastifyRequest) => can(req.user, "manageOrg");
  const tenant = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) =>
    withTenant(sql, { tenantId: req.user.tid }, fn);
  const mailDeps = { mailer, webUrl: config.webUrl, log };
  const ctx: UploadContext = { sql, keyring, config, intake, admins, staff, uploaders, isAdmin, tenant, mailDeps };

  registerUploadAreas(app, ctx);

  // ── Uploading ──

  registerUploadStart(app, ctx);

  // The file's bytes: checked, scanned and read like a connector's, then deleted (ADR 0393, 0394).
  await app.register(async (files) => {
    files.addContentTypeParser(
      "*",
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
    // In one piece, or in parts for a large file (ADR 0475).
    uploadContentRoutes(files, { sql, intake, config, uploaders, tenant });
  });

  registerUploadList(app, ctx);

  // ── Quarantine: administrators decide trainers' uploads ──

  registerQuarantine(app, ctx);
}
