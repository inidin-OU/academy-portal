/**
 * The routes for whole documents translated by DeepL: upload, list, state, download and the trash.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { scanUpload } from "../../security/upload-scan.js";
import type { Readable } from "node:stream";
import { z } from "zod";
import {
  MAX_TRANSLATION_DOCUMENT_BYTES,
  TranslateDocumentQuery,
  translatableDocuments,
  type TranslationDocumentView,
} from "@academy/contracts";
import { withTenant, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import type { ObjectStore } from "../../storage/store.js";
import { readAll } from "../../storage/images.js";
import { trashInOrganisation } from "../../trash/trash.js";
import { deeplFailure, deeplFor, type TranslationDeps } from "./routes.js";

const F_KEY = "translation_documents.deepl_key";
const IdParams = z.object({ id: z.uuid() });

interface DocRow {
  id: string;
  tenantId: string;
  filename: string;
  contentType: string;
  sizeBytes: string;
  target: string;
  deeplId: string;
  deeplKey: string;
  status: TranslationDocumentView["status"];
  secondsRemaining: number | null;
  billedCharacters: number | null;
  resultKey: string | null;
  error: string | null;
  createdByName: string | null;
  createdAt: Date;
}

const toView = (r: DocRow): TranslationDocumentView => ({
  id: r.id,
  filename: r.filename,
  contentType: r.contentType,
  sizeBytes: Number(r.sizeBytes),
  target: r.target,
  status: r.status,
  secondsRemaining: r.secondsRemaining,
  billedCharacters: r.billedCharacters,
  error: r.error,
  createdBy: r.createdByName,
  createdAt: r.createdAt.toISOString(),
});

const SELECT = (tx: Tx) =>
  tx`select d.*, u.name as created_by_name from translation_documents d left join users u on u.id = d.created_by`;

/** "Handbuch.pdf" into DE → "Handbuch (DE).pdf". */
const translatedName = (filename: string, target: string) => {
  const dot = filename.lastIndexOf(".");
  return `${filename.slice(0, dot)} (${target.toUpperCase()})${filename.slice(dot)}`.slice(0, 255);
};

/**
 * Whole documents translated by DeepL with their layout kept (PDF, Word, PowerPoint, Excel, text,
 * HTML). The upload goes straight to DeepL; the translated file is fetched once it is ready (DeepL
 * hands it out only once) and kept for download.
 */
export async function translationDocumentRoutes(app: FastifyInstance, deps: TranslationDeps & { store: ObjectStore }) {
  const ctx = documentContext(app, deps);
  for (const type of new Set(Object.values(translatableDocuments))) {
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  }
  registerDocumentUpload(app, ctx);
  registerDocumentReads(app, ctx);
}

/**
 * What both parts of the document routes share: the dependencies, the guard and `refresh`. Built once per
 * registration.
 */
function documentContext(app: FastifyInstance, deps: TranslationDeps & { store: ObjectStore }) {
  const { sql, store, keyring } = deps;
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };

  /** Asks DeepL how far a document is; fetches and keeps the result once it is done. */
  async function refresh(tx: Tx, row: DocRow): Promise<DocRow> {
    if (row.status !== "translating") return row;
    const deepl = await deeplFor(tx, row.tenantId, deps);
    const key = await keyring.decrypt(tx, row.tenantId, F_KEY, row.deeplKey);
    const status = await deepl.documentStatus(row.deeplId, key);
    if (status.status === "error") {
      const [failed] = await tx<DocRow[]>`
        update translation_documents set status = 'failed', error = ${(status.error_message ?? "DeepL could not translate the document").slice(0, 500)}, updated_at = now()
        where id = ${row.id} returning *
      `;
      return { ...row, ...failed! };
    }
    if (status.status !== "done") {
      await tx`update translation_documents set seconds_remaining = ${status.seconds_remaining ?? null}, updated_at = now() where id = ${row.id}`;
      return { ...row, secondsRemaining: status.seconds_remaining ?? null };
    }
    const bytes = await deepl.documentResult(row.deeplId, key);
    // Object keys allow no spaces or brackets: the file's name lives in the row, not the key.
    const resultKey = `translations/${row.tenantId}/${row.id}/result.${row.filename.split(".").pop()!.toLowerCase()}`;
    await store.put(resultKey, bytes);
    await tx`
      update translation_documents set status = 'done', result_key = ${resultKey}, billed_characters = ${status.billed_characters ?? null},
        seconds_remaining = null, updated_at = now()
      where id = ${row.id}
    `;
    return {
      ...row,
      status: "done",
      resultKey,
      billedCharacters: status.billed_characters ?? null,
      secondsRemaining: null,
    };
  }
  return { sql, store, keyring, deps, authoring, refresh };
}

/** The context both parts of the document routes are given. */
type DocumentContext = ReturnType<typeof documentContext>;

/** The upload of a document, which goes straight to DeepL. */
function registerDocumentUpload(app: FastifyInstance, ctx: DocumentContext) {
  const { sql, keyring, deps, authoring } = ctx;
  /** Upload: the raw file, with its name and the languages in the query string. */
  app.post(
    "/v1/translate/documents",
    { ...authoring, bodyLimit: MAX_TRANSLATION_DOCUMENT_BYTES + 1024 },
    async (req, reply) => {
      const q = TranslateDocumentQuery.parse(req.query);
      const ext = q.filename.split(".").pop()!.toLowerCase();
      const contentType = translatableDocuments[ext];
      if (!contentType || !q.filename.includes("."))
        throw new HttpError(
          400,
          "unsupported_document",
          "DeepL translates PDF, Word, PowerPoint, Excel, text and HTML files",
        );
      if (!req.body || typeof (req.body as Readable).pipe !== "function")
        throw new HttpError(400, "unsupported_document", "send the file itself as the request body");
      const bytes = await readAll(req.body as Readable, MAX_TRANSLATION_DOCUMENT_BYTES).catch(() => {
        throw new HttpError(413, "too_large", "documents can have at most 30 MB");
      });
      // Scanned before it goes anywhere (ADR 0407).
      await scanUpload(bytes, "translation document");
      const user = req.user;
      const doc = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const deepl = await deeplFor(tx, user.tid, deps);
        const started = await deepl
          .uploadDocument(bytes, q.filename, contentType, {
            target: q.target,
            source: q.source,
            formality: q.formality,
          })
          .catch(deeplFailure);
        const [row] = await tx<{ id: string }[]>`
        insert into translation_documents (tenant_id, filename, content_type, size_bytes, target, source, formality, deepl_id, deepl_key, created_by)
        values (${user.tid}, ${translatedName(q.filename, q.target)}, ${contentType}, ${bytes.length}, ${q.target.toUpperCase()}, ${q.source ?? null},
                ${q.formality}, ${started.document_id}, ${await keyring.encrypt(tx, user.tid, F_KEY, started.document_key)}, ${user.sub})
        returning id
      `;
        const [view] = await tx<DocRow[]>`${SELECT(tx)} where d.id = ${row!.id}`;
        return toView(view!);
      });
      return reply.status(201).send({ document: doc });
    },
  );
}

/** The list of documents, one document's state, its translated file, and the trash. */
function registerDocumentReads(app: FastifyInstance, ctx: DocumentContext) {
  const { sql, store, authoring, refresh } = ctx;
  app.get("/v1/translate/documents", authoring, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<DocRow[]>`${SELECT(tx)} order by d.created_at desc limit 50`,
    );
    return { documents: rows.map(toView) };
  });

  /** The document's state; asks DeepL while it is being translated. */
  app.get("/v1/translate/documents/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const doc = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [row] = await tx<DocRow[]>`${SELECT(tx)} where d.id = ${id}`;
      if (!row) throw notFound("document");
      return toView(await refresh(tx, row).catch(deeplFailure));
    });
    return { document: doc };
  });

  app.get("/v1/translate/documents/:id/file", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const [row] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<DocRow[]>`${SELECT(tx)} where d.id = ${id}`,
    );
    const stream = row?.resultKey ? await store.get(row.resultKey) : null;
    if (!row || !stream) throw notFound("document");
    return reply
      .header("content-type", row.contentType)
      .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(row.filename)}`)
      .header("cache-control", "private, no-store")
      .send(stream);
  });

  app.delete("/v1/translate/documents/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    // To the trash (ADR 0326): the translation stays in the store until it is deleted for good.
    await withTenant(sql, { tenantId }, async (tx) => {
      const [d] = await tx<
        { filename: string; target: string; createdBy: string | null }[]
      >`select filename, target, created_by from translation_documents where id = ${id}`;
      if (!d) throw notFound("document");
      await trashInOrganisation(tx, {
        tenantId,
        kind: "translation_document",
        itemId: id,
        title: `${d.filename} (${d.target})`,
        ownerUserId: d.createdBy,
        deletedBy: req.user.sub,
        scope: "organisation",
      });
    });
    return reply.status(204).send();
  });
}
