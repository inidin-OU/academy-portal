import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { KnowledgeLimits } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { DOCLING_TYPES, TEXT_TYPES, extensionOf } from "./docling.js";
import { fileLimits, maxBytesFor, type FileRefusal } from "./file-check.js";
import { copyProtectedConfirmed, markCopyProtected } from "./copy-protected.js";
import { checkFileAt } from "./file-check-path.js";
import { intakeDir, type KnowledgeIntake } from "./intake.js";
import { knowledgeLimits, takeFileRead } from "./limits.js";
import { AUDIO_TYPES, VIDEO_TYPES } from "./recordings.js";
import { TABLE_TYPES } from "./tables/read-table.js";

/** Writes a request body to a file, refusing more than `max` bytes; its size and SHA-256 come along (ADR 0472). */
export async function saveBody(body: Readable, path: string, max: number): Promise<{ size: number; sha256: string }> {
  let size = 0;
  const hash = createHash("sha256");
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      hash.update(chunk);
      done(
        size > max ? new HttpError(413, "too_large", `the file is larger than ${Math.round(max / 1048576)} MB`) : null,
        chunk,
      );
    },
  });
  await pipeline(body, limit, createWriteStream(path, { mode: 0o600 }));
  return { size, sha256: hash.digest("hex") };
}

/** Whether the portal reads a file of this kind at all (with or without its document reader). */
export const readable = (ext: string, readsFiles: boolean) =>
  TEXT_TYPES.includes(ext) ||
  TABLE_TYPES.includes(ext) ||
  AUDIO_TYPES.includes(ext) ||
  VIDEO_TYPES.includes(ext) ||
  (readsFiles && DOCLING_TYPES.includes(ext));

/** The file types a connector may send (ADR 0473: tables with or without the document reader). */
export const fileTypes = (readsFiles: boolean) => [
  ...new Set([...(readsFiles ? DOCLING_TYPES : []), ...TEXT_TYPES, ...TABLE_TYPES]),
];

/** What a file the byte check refused answers (ADR 0393, 0394): the same wherever it is read. */
export function refusedFile(refused: FileRefusal, ext: string): HttpError {
  return refused === "file_type_mismatch"
    ? new HttpError(415, "file_type_unsupported", `the file's content isn't a .${ext} file`)
    : refused === "encrypted"
      ? new HttpError(
          415,
          "file_type_unsupported",
          "the file is encrypted or protected by a password: save it without protection and send it again",
        )
      : refused === "copy_protected"
        ? new HttpError(
            409,
            "copy_protected",
            "the PDF is encrypted and restricts copying, so its active content can't be checked: confirm that your organisation may use its content, then it is read",
          )
        : refused === "active_content"
          ? new HttpError(
              415,
              "file_type_unsupported",
              "the file carries active content (macros, scripts, launch actions or embedded programs)",
            )
          : new HttpError(
              413,
              "too_large",
              refused === "image_too_large"
                ? "the picture has more pixels than the platform allows"
                : "the file unpacks into more than the platform allows",
            );
}

/**
 * Takes a document's file in, whichever way it came (a connector, or a person's upload; ADR 0400):
 * written to the intake folder, its bytes checked against its name, its unpacked size and active
 * content (ADR 0393, 0394), counted against the organisation's files a day (ADR 0022), and handed to
 * the reader, which scans it and deletes it whatever happens. A file that fails here is deleted at
 * once and the document marked with why (`skip`). Returns the file's SHA-256.
 */
export async function receiveFile(
  deps: { sql: Sql; intake: KnowledgeIntake; maxFileBytes: number; limits: KnowledgeLimits },
  doc: { tenantId: string; id: string; name: string },
  body: Readable,
  skip: (reason: string, again?: boolean) => Promise<unknown>,
): Promise<string> {
  const { sql, intake } = deps;
  const ext = extensionOf(doc.name);
  if (!readable(ext, intake.readsFiles)) {
    await skip("file_type_unsupported");
    throw new HttpError(415, "file_type_unsupported", `the portal doesn't read .${ext || "?"} files`);
  }
  const limits = await fileLimits(sql, deps.maxFileBytes);
  const dir = intakeDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, randomUUID());
  let sha256: string;
  try {
    sha256 = (await saveBody(body, path, maxBytesFor(ext, limits))).sha256;
  } catch (err) {
    await rm(path, { force: true });
    throw err;
  }
  await receiveSaved(deps, doc, path, skip);
  return sha256;
}

/**
 * A file already on disk in the intake folder (sent in one piece, or put together from its parts:
 * ADR 0475), checked and counted, then handed to the reader; deleted at once when it fails here.
 */
export async function receiveSaved(
  deps: { sql: Sql; intake: KnowledgeIntake; maxFileBytes: number; limits: KnowledgeLimits },
  doc: { tenantId: string; id: string; name: string },
  path: string,
  skip: (reason: string, again?: boolean) => Promise<unknown>,
): Promise<void> {
  const { sql, intake } = deps;
  const ext = extensionOf(doc.name);
  const limits = await fileLimits(sql, deps.maxFileBytes);
  try {
    // Its bytes must be what its name says, it must not unpack into more than allowed (ADR 0393), and nothing in it may run (ADR 0394).
    const refused = await checkFileAt(path, ext, limits);
    // A copy-protected PDF is taken once the organisation confirmed its rights to it (ADR 0534).
    const confirmed = refused === "copy_protected" && (await copyProtectedConfirmed(sql, doc.tenantId, doc.id));
    if (refused && !confirmed) {
      await skip(refused);
      throw refusedFile(refused, ext);
    }
    await markCopyProtected(sql, doc.tenantId, doc.id, confirmed);
    // Files the document reader takes count against the organisation's daily limit (ADR 0022).
    if (!TEXT_TYPES.includes(ext)) {
      const taken = await withTenant(sql, { tenantId: doc.tenantId }, async (tx) => {
        const { fileReadsPerDay } = await knowledgeLimits(tx, doc.tenantId, deps.limits);
        return takeFileRead(tx, doc.tenantId, fileReadsPerDay);
      });
      if (!taken) {
        await skip("limit_file_reads", true);
        throw new HttpError(
          409,
          "limit_reached",
          "the organisation's files to read today are used up: the document is read later",
        );
      }
    }
  } catch (err) {
    await rm(path, { force: true });
    throw err;
  }
  intake.readFile(doc.tenantId, doc.id, path, doc.name);
}
