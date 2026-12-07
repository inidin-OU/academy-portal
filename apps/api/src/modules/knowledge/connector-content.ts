import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { appendPart, partsState, startParts, type PartsState } from "../../knowledge/chunked.js";
import { extensionOf } from "../../knowledge/docling.js";
import type { KnowledgeIntake } from "../../knowledge/intake.js";
import { receiveFile } from "../../knowledge/receive.js";

/**
 * A connector's files (ADR 0016, 0393): in one piece, or in parts (ADR 0475), every request under the
 * connector's own token. The checks are the same for every way a file comes in; past the day's
 * limit a file is offered again on a later sync (empty etag).
 */

const MIME_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "text/html": "html",
  "text/markdown": "md",
  "text/plain": "txt",
  "text/csv": "csv",
  "text/tab-separated-values": "tsv",
};

const Announce = z.object({ size: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const Offset = z.object({ offset: z.coerce.number().int().min(0) });

export interface FileDoc {
  id: string;
  title: string;
  path: string;
  mime: string | null;
  contentPolicy: "markdown_only" | "files_allowed";
}

/** The name a document's file is read by: its path's or title's, else by its type. */
export const fileName = (doc: FileDoc) =>
  [doc.path, doc.title].map((n) => n.split(/[\\/]/).pop()!).find((n) => extensionOf(n)) ??
  `${doc.title}.${MIME_EXT[doc.mime ?? ""] ?? "bin"}`;

/** Marks a document whose file was refused; `again`: offered again on the next sync. */
const skipper = (sql: Sql, tenantId: string, id: string) => (reason: string, again?: boolean) =>
  withTenant(
    sql,
    { tenantId },
    (tx) => tx`
      update knowledge_documents set status = 'skipped', status_reason = ${reason},
        etag = case when ${again ?? false} then '' else etag end, updated_at = now()
      where id = ${id}
    `,
  );

interface Deps {
  sql: Sql;
  intake: KnowledgeIntake;
  config: Config;
}

/** Receives a connector's file sent in one piece. */
export async function receiveConnectorFile(deps: Deps, tenantId: string, doc: FileDoc, body: Readable): Promise<void> {
  if (doc.contentPolicy === "markdown_only")
    throw new HttpError(415, "files_not_allowed", "this source takes only Markdown: read files where they are");
  const { sql, intake, config } = deps;
  await receiveFile(
    { sql, intake, maxFileBytes: config.knowledge.maxFileBytes, limits: config.knowledge.limits },
    { tenantId, id: doc.id, name: fileName(doc) },
    body,
    skipper(sql, tenantId, doc.id),
  );
}

/** The routes for a connector's file in parts, next to its content route. */
export function connectorPartRoutes(
  files: FastifyInstance,
  deps: Deps & {
    guarded: { preHandler: (req: FastifyRequest) => Promise<void> };
    documentOf: (req: FastifyRequest) => Promise<{ tenantId: string; doc: FileDoc }>;
  },
): void {
  const { sql, intake, config, guarded, documentOf } = deps;
  const receiving = { sql, intake, maxFileBytes: config.knowledge.maxFileBytes, limits: config.knowledge.limits };
  const filesOf = async (req: FastifyRequest) => {
    const { tenantId, doc } = await documentOf(req);
    if (doc.contentPolicy === "markdown_only")
      throw new HttpError(415, "files_not_allowed", "this source takes only Markdown: read files where they are");
    return { tenantId, doc, ref: { tenantId, id: doc.id, name: fileName(doc) } };
  };
  // As written, not built by connectorPaths: that would encode the parameter's colon.
  const path = "/v1/connector/sources/:id/documents/:externalId/content/parts";
  files.post(path, guarded, async (req): Promise<{ parts: PartsState }> => {
    const { ref } = await filesOf(req);
    return { parts: await startParts(receiving, ref, parseBody(Announce, req.body)) };
  });
  files.get(path, guarded, async (req): Promise<{ parts: PartsState }> => {
    const { ref } = await filesOf(req);
    const parts = await partsState(sql, ref);
    if (!parts) throw new HttpError(404, "not_found", "no upload in parts under way for this document");
    return { parts };
  });
  files.put(
    path,
    { ...guarded, bodyLimit: 64 * 1048576 + 64 * 1024 },
    async (req, reply): Promise<{ parts: PartsState & { done: boolean }; result?: "reading" }> => {
      const { tenantId, doc, ref } = await filesOf(req);
      const { offset } = Offset.parse(req.query);
      const parts = await appendPart(receiving, ref, offset, req.body as Readable, skipper(sql, tenantId, doc.id));
      return parts.done ? reply.status(202).send({ parts, result: "reading" }) : { parts };
    },
  );
}

/** A connector's document by its source and external id, with its source's content policy. */
export async function fileDocument(
  tx: Tx,
  source: { contentPolicy: FileDoc["contentPolicy"] },
  sourceId: string,
  externalId: string,
): Promise<FileDoc> {
  const [d] = await tx<(Omit<FileDoc, "contentPolicy"> & { handling: string })[]>`
    select id, title, path, mime, handling from knowledge_documents where source_id = ${sourceId} and external_id = ${externalId}
  `;
  if (!d) throw new HttpError(404, "not_found", "report the document's metadata first");
  // To be skipped (ADR 0494): its content isn't taken, whoever sends it.
  if (d.handling === "skip")
    throw new HttpError(409, "document_skipped", "this document is skipped; its content isn't taken");
  const { handling: _, ...doc } = d;
  return { ...doc, contentPolicy: source.contentPolicy };
}
