/** The Pro documents' routes: a person's own files, read into passages for the companion, and their removal. */
import type { FastifyInstance } from "fastify";
import { PRO_DOCUMENT_BYTES, PRO_DOCUMENTS_MAX, type ProDocument } from "@academy/contracts";
import { HttpError } from "../../errors.js";
import { splitMarkdown } from "../../knowledge/chunks.js";
import { DOCLING_TYPES, extensionOf, TEXT_TYPES } from "../../knowledge/docling.js";
import { checkFile, fileLimits } from "../../knowledge/file-check.js";
import { refusedFile } from "../../knowledge/receive.js";
import { scanUpload } from "../../security/upload-scan.js";
import { trashForAccount } from "../../trash/trash.js";
import { Id, type ProContext } from "./shared.js";

/**
 * Own documents: the list, the upload (its own plugin scope, for the raw-bytes body parser) and the move to the
 * trash.
 */
export async function registerProDocuments(app: FastifyInstance, { sql, redis, docling, authed, pro }: ProContext) {
  const documents = async (id: string): Promise<ProDocument[]> =>
    (
      await sql<{ id: string; title: string; filename: string; bytes: number; passages: number; createdAt: Date }[]>`
    select id, title, filename, bytes, passages, created_at from pro_documents where account_id = ${id} and trashed_at is null order by created_at desc`
    ).map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }));
  app.get("/v1/pro/documents", authed, async (req) => ({ documents: await documents(await pro(req)) }));
  await app.register(async (files) => {
    files.addContentTypeParser(
      "application/octet-stream",
      { parseAs: "buffer", bodyLimit: PRO_DOCUMENT_BYTES },
      (_req, body, done) => done(null, body),
    );
    files.post("/v1/pro/documents", { ...authed, bodyLimit: PRO_DOCUMENT_BYTES }, async (req) => {
      const id = await pro(req);
      let name = "";
      try {
        name = decodeURIComponent(String(req.headers["x-file-name"] ?? ""))
          .trim()
          .slice(0, 200);
      } catch {
        name = "";
      }
      const ext = extensionOf(name);
      if (!name || (!TEXT_TYPES.includes(ext) && !DOCLING_TYPES.includes(ext)))
        throw new HttpError(415, "unsupported_file", "this kind of file can't be added");
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, "empty_file", "the file is empty");
      // As every file the portal reads (ADR 0393, 0394, 0407): its bytes must be what its name says,
      // nothing in it may run, and the malware scanner must find nothing.
      const refused = checkFile(req.body, ext, await fileLimits(sql, PRO_DOCUMENT_BYTES));
      if (refused) throw refusedFile(refused, ext);
      await scanUpload(req.body, "pro document");
      const [n] = await sql<
        { n: number }[]
      >`select count(*)::int as n from pro_documents where account_id = ${id} and trashed_at is null`;
      if (n!.n >= PRO_DOCUMENTS_MAX) throw new HttpError(409, "pro_limit", `at most ${PRO_DOCUMENTS_MAX} documents`);
      await redis.incr(`pro:docs:${id}`).then(async (c) => {
        if (c === 1) await redis.expire(`pro:docs:${id}`, 3600);
        if (c > 30) throw new HttpError(429, "too_many_attempts", "too many uploads; try again later");
      });
      let markdown: string;
      if (TEXT_TYPES.includes(ext)) markdown = req.body.toString("utf8");
      else if (docling)
        markdown = await docling.toMarkdown(req.body, name).catch(() => {
          throw new HttpError(422, "pro_document_unreadable", "the document couldn't be read");
        });
      else throw new HttpError(415, "unsupported_file", "only text and Markdown can be read here");
      const passages = splitMarkdown(markdown).slice(0, 2000);
      if (!passages.length) throw new HttpError(422, "pro_document_unreadable", "the document has no readable text");
      const title = name.replace(/\.[^.]+$/, "").slice(0, 200) || name;
      await sql.begin(async (tx) => {
        const [d] = await tx<
          { id: string }[]
        >`insert into pro_documents (account_id, title, filename, bytes, passages) values (${id}, ${title}, ${name}, ${(req.body as Buffer).length}, ${passages.length}) returning id`;
        for (let i = 0; i < passages.length; i += 200) {
          const rows = passages
            .slice(i, i + 200)
            .map((p) => ({ document_id: d!.id, account_id: id, heading: p.heading.slice(0, 500), text: p.text }));
          await tx`insert into pro_document_chunks ${tx(rows)}`;
        }
      });
      return { documents: await documents(id) };
    });
  });
  app.delete("/v1/pro/documents/:id", authed, async (req) => {
    const id = await pro(req),
      { id: doc } = Id.parse(req.params);
    // To the trash (ADR 0325): the person restores it for 30 days; its passages stay until it is deleted for good.
    const [d] = await sql<
      { title: string }[]
    >`select title from pro_documents where id = ${doc} and account_id = ${id} and trashed_at is null`;
    if (d) await trashForAccount(sql, { accountId: id, kind: "pro_document", itemId: doc, title: d.title });
    return { documents: await documents(id) };
  });
}
