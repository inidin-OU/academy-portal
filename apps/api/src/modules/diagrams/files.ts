import type { FastifyReply } from "fastify";
import type { Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import type { ObjectStore } from "../../storage/store.js";
import type { FileRow } from "./load.js";

/** Types a file may be served as; anything else goes out as a plain download. */
const SAFE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"]);

/** A file of a diagram that is not in the trash, or undefined. */
export async function diagramFile(tx: Tx, diagramId: string, fileId: string): Promise<FileRow | undefined> {
  // Joined with its diagram: a diagram in the trash (ADR 0325) hands out no files.
  const [file] = await tx<
    FileRow[]
  >`select f.* from diagram_files f join diagrams d on d.id = f.diagram_id where f.id = ${fileId} and f.diagram_id = ${diagramId}`;
  return file;
}

/** Always a download: a file someone attached is not shown as a page of ours. */
export async function sendDiagramFile(store: ObjectStore, reply: FastifyReply, file: FileRow | undefined) {
  const stream = file && (await store.get(file.storageKey));
  if (!file || !stream) throw notFound("file");
  const ascii = file.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return reply
    .header("content-type", SAFE_TYPES.has(file.contentType) ? file.contentType : "application/octet-stream")
    .header(
      "content-disposition",
      `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    )
    .header("x-content-type-options", "nosniff")
    .header("cache-control", "private, no-store")
    .send(stream);
}
