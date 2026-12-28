// Large knowledge files sent in parts: announced, taken part by part, and put together for the intake.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { KnowledgeLimits } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { extensionOf, TEXT_TYPES } from "./docling.js";
import { fileLimits, maxBytesFor } from "./file-check.js";
import { NODE } from "./intake-jobs.js";
import { intakeDir, type KnowledgeIntake } from "./intake.js";
import { tenantDaySql } from "../time/customer.js";
import { knowledgeLimits } from "./limits.js";
import { readable, receiveSaved } from "./receive.js";
import { debugIgnored } from "../logging/ignored.js";

/**
 * A file sent in parts (ADR 0475), by a person's upload or a connector, each under its own sign-in
 * (no new open endpoint): its size and SHA-256 are announced first, then the parts come with their
 * offset, each may be sent again, and the file grows on disk on the node that took the first part.
 * Whole, its hash is checked and it is read like a file sent in one piece. The organisation's files
 * a day and storage are checked before the first part; a half upload goes after 24 hours.
 */

/** The most one part may carry. */
export const PART_BYTES = 64 * 1048576;

export interface PartsState {
  size: number;
  /** The file's SHA-256 as announced. */
  sha256: string;
  received: number;
  partBytes: number;
  expiresAt: string;
}

interface Deps {
  sql: Sql;
  intake: KnowledgeIntake;
  maxFileBytes: number;
  limits: KnowledgeLimits;
}

interface Doc {
  tenantId: string;
  id: string;
  name: string;
}

interface Row {
  node: string;
  path: string;
  size: string;
  sha256: string;
  received: string;
  expiresAt: Date;
}

const state = (r: Row): PartsState => ({
  size: Number(r.size),
  sha256: r.sha256,
  received: Number(r.received),
  partBytes: PART_BYTES,
  expiresAt: r.expiresAt.toISOString(),
});

async function rowOf(sql: Sql, doc: Doc): Promise<Row | null> {
  const [r] = await withTenant(
    sql,
    { tenantId: doc.tenantId },
    (tx) => tx<Row[]>`
      select node, path, size::text, sha256, received::text, expires_at from knowledge_chunked_uploads
      where document_id = ${doc.id} and expires_at > now()
    `,
  );
  return r ?? null;
}

/** Announces a file of this size and hash; the same file announced again goes on where it stopped. */
export async function startParts(deps: Deps, doc: Doc, file: { size: number; sha256: string }): Promise<PartsState> {
  const ext = extensionOf(doc.name);
  if (!readable(ext, deps.intake.readsFiles))
    throw new HttpError(415, "file_type_unsupported", `the portal doesn't read .${ext || "?"} files`);
  const limits = await fileLimits(deps.sql, deps.maxFileBytes);
  const max = maxBytesFor(ext, limits);
  if (file.size > max) throw new HttpError(413, "too_large", `the file is larger than ${Math.round(max / 1048576)} MB`);
  await roomFor(deps, doc, ext);
  const before = await rowOf(deps.sql, doc);
  if (before && before.node === NODE && Number(before.size) === file.size && before.sha256 === file.sha256) {
    const on = await stat(before.path).catch(
      debugIgnored("knowledge.chunk-stat", "a part file that is gone is written again", null),
    );
    if (on) return state(before);
  }
  if (before)
    await rm(before.path, { force: true }).catch(
      debugIgnored("knowledge.chunk-remove", "an old part file that can't be removed is swept at the next start"),
    );
  const dir = intakeDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `parts-${randomUUID()}`);
  await writeFile(path, "", { mode: 0o600 });
  const [row] = await withTenant(
    deps.sql,
    { tenantId: doc.tenantId },
    (tx) => tx<Row[]>`
      insert into knowledge_chunked_uploads (document_id, tenant_id, node, path, name, size, sha256)
      values (${doc.id}, ${doc.tenantId}, ${NODE}, ${path}, ${doc.name}, ${file.size}, ${file.sha256})
      on conflict (document_id) do update set node = excluded.node, path = excluded.path, name = excluded.name,
        size = excluded.size, sha256 = excluded.sha256, received = 0, expires_at = now() + interval '24 hours', created_at = now()
      returning node, path, size::text, sha256, received::text, expires_at
    `,
  );
  return state(row!);
}

/** The organisation still reads files today and has storage left: checked before the first part. */
async function roomFor(deps: Deps, doc: Doc, ext: string): Promise<void> {
  await withTenant(deps.sql, { tenantId: doc.tenantId }, async (tx) => {
    const { fileReadsPerDay, storageMb } = await knowledgeLimits(tx, doc.tenantId, deps.limits);
    const [u] = await tx<{ reads: number | null; stored: string | null }[]>`
      select (select files from knowledge_file_reads where day = ${tenantDaySql(tx, doc.tenantId)}) as reads,
        (select sum(stored_bytes)::text from knowledge_documents) as stored
    `;
    if (!TEXT_TYPES.includes(ext) && (u?.reads ?? 0) >= fileReadsPerDay)
      throw new HttpError(409, "limit_reached", "the organisation's files to read today are used up: send it tomorrow");
    if (Number(u?.stored ?? 0) >= storageMb * 1048576)
      throw new HttpError(409, "limit_storage", "the organisation's storage for knowledge is full");
  });
}

/** Where a file sent in parts stands, or null when none is under way. */
export async function partsState(sql: Sql, doc: Doc): Promise<PartsState | null> {
  const r = await rowOf(sql, doc);
  return r ? state(r) : null;
}

/**
 * One part at `offset`: the offset must be where the file stands (the client asks if unsure), or
 * before it when a part is sent again. The last part makes the file whole: its hash is checked and
 * it goes to the reader (`done`).
 */
export async function appendPart(
  deps: Deps,
  doc: Doc,
  offset: number,
  body: Readable,
  skip: (reason: string, again?: boolean) => Promise<unknown>,
): Promise<PartsState & { done: boolean }> {
  const r = await rowOf(deps.sql, doc);
  if (!r) throw new HttpError(404, "not_found", "announce the file first; a half upload goes after 24 hours");
  // Parts are put together where the first one landed.
  if (r.node !== NODE) throw new HttpError(409, "upload_elsewhere", "this upload is under way on another server");
  const size = Number(r.size);
  const received = Number(r.received);
  if (offset > received)
    throw new HttpError(409, "offset_mismatch", `the file stands at ${received} bytes: send the part from there`);
  // A part sent again: what came after its offset goes.
  if (offset < received) await truncate(r.path, offset);
  const room = Math.min(PART_BYTES, size - offset);
  const n = await writeAt(body, r.path, offset, room);
  const now = offset + n;
  await withTenant(
    deps.sql,
    { tenantId: doc.tenantId },
    (tx) => tx`update knowledge_chunked_uploads set received = ${now} where document_id = ${doc.id}`,
  );
  if (now < size) return { ...state({ ...r, received: String(now) }), done: false };
  await complete(deps, doc, r, skip);
  return { ...state({ ...r, received: String(now) }), done: true };
}

/** Writes a body at an offset of the file, refusing more than `room` bytes. */
async function writeAt(body: Readable, path: string, offset: number, room: number): Promise<number> {
  let n = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      n += chunk.length;
      done(n > room ? new HttpError(413, "part_too_large", `a part carries at most ${room} bytes here`) : null, chunk);
    },
  });
  await pipeline(body, limit, createWriteStream(path, { flags: "r+", start: offset }));
  return n;
}

/** The whole file: its hash is the announced one, then it is received like any other. */
async function complete(
  deps: Deps,
  doc: Doc,
  r: Row,
  skip: (reason: string, again?: boolean) => Promise<unknown>,
): Promise<void> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(r.path, { highWaterMark: 1 << 20 })) hash.update(chunk as Buffer);
  await withTenant(
    deps.sql,
    { tenantId: doc.tenantId },
    (tx) => tx`delete from knowledge_chunked_uploads where document_id = ${doc.id}`,
  );
  if (hash.digest("hex") !== r.sha256) {
    await rm(r.path, { force: true });
    throw new HttpError(422, "checksum_mismatch", "the file put together isn't the one announced: send it again");
  }
  await receiveSaved(deps, doc, r.path, skip);
}
