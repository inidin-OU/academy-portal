import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { KnowledgeLimits, KnowledgeReadGap } from "@academy/contracts";
import { instructionsSuspected, stripInvisible } from "../ai/material.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql } from "../db/client.js";
import { textSearchConfig } from "../media/language.js";
import { knowledgeLimits } from "./limits.js";
import { ContentHasher, MarkdownSplitter, type FileLine, type SplitterState } from "./markdown-stream.js";
import { locationOf } from "./read-gaps.js";
import type { Passage } from "./chunks.js";
import { settledStatus, type Findings } from "./status.js";

const F_TEXT = "knowledge_document_chunks.text";
/** Passages written in one short transaction. */
const BLOCK = 200;
/** A checkpoint at most every this many passages (each one writes what waits first). */
const CHECKPOINT_EVERY = 2000;

/** Where storing a document stands, kept with its intake job so that a stopped process goes on there. */
export interface StoreCheckpoint {
  /** The content's hash and whether it seemed to steer an AI, from the first reading. */
  hash: string;
  suspected: boolean;
  /** Who stores the document now: a newer intake takes over and this one stops. */
  token: string;
  /** Where the next line starts, the next passage's number, the bytes and passages kept so far. */
  offset: number;
  seq: number;
  bytes: number;
  cut: number;
  /** The storage limit was reached: what follows is only counted. */
  full: boolean;
  splitter: SplitterState;
}

/** How far a document has been read, for the list ("340 MB of 1.2 GB", ADR 0472). */
export interface Progress {
  unit: "bytes" | "rows" | "pages";
  done: number;
  total: number | null;
}

export type StoreResult = "stored" | "unchanged" | "empty" | "superseded";

/** Lines of the content, from a byte (or character) offset on: a file on disk or a string. */
export type LineSource = (from: number) => AsyncIterable<FileLine> | Iterable<FileLine>;

interface Deps {
  sql: Sql;
  keyring: Keyring;
  limits: KnowledgeLimits;
}

interface Options {
  language?: string;
  /** Where an earlier run of this intake stopped. */
  resume?: StoreCheckpoint | null;
  /** Called at each block with where to go on from; the job keeps it. */
  checkpoint?: (c: StoreCheckpoint) => Promise<void>;
  /** The size of what is read, for the progress shown (in the units of the source's offsets). */
  total?: number | null;
  /** What the reader didn't keep (rows past the most per sheet, pages past the most per PDF): shown with the document. */
  readerCut?: { reason: "limit_rows" | "limit_pages"; count: number };
  /** What the reader couldn't read (ADR 0511): kept with the document. */
  gaps?: KnowledgeReadGap[];
}

/**
 * Stores a document's content in passages, sealed, without ever holding the whole text (ADR 0472):
 * one reading for the hash (unchanged content keeps its analysis, and nothing else happens), then a
 * second that cuts and writes block by block, each block a short transaction and a checkpoint. The
 * document stays `processing` until its last passage is in; only then may analysis and search use
 * it. Passages past the organisation's storage limit (ADR 0022) aren't kept: the document says how
 * many, and why (`cut_passages`, `cut_reason`), instead of being cut silently.
 */
export async function storePassages(
  deps: Deps,
  tenantId: string,
  documentId: string,
  lines: LineSource,
  opts: Options = {},
): Promise<StoreResult> {
  const first = opts.resume ?? (await firstReading(lines));
  const lang = opts.language ? textSearchConfig(opts.language) : "simple";
  if (!opts.resume) {
    const start = await begin(deps.sql, tenantId, documentId, first.hash);
    if (start !== "changed") return start;
  }
  const c: StoreCheckpoint = opts.resume ?? {
    hash: first.hash,
    suspected: first.suspected,
    token: randomUUID(),
    offset: 0,
    seq: 0,
    bytes: 0,
    cut: 0,
    full: false,
    splitter: { trail: [], tableHeader: null },
  };
  if (!(await claim(deps.sql, tenantId, documentId, c))) return "superseded";
  const room = await storageRoom(deps, tenantId, documentId);
  const writer = new Writer(deps, { tenantId, documentId, c, lang, room, total: opts.total ?? null });
  const splitter = new MarkdownSplitter(c.splitter);
  try {
    for await (const { line, next } of lines(c.offset)) {
      splitter.push(stripInvisible(line));
      writer.position = next;
      const ready = splitter.drain();
      if (!ready.length) continue;
      await writer.add(ready);
      // Between two blocks, with nothing open: a stopped process goes on from the next line.
      if (opts.checkpoint && splitter.settled && writer.sinceCheckpoint >= CHECKPOINT_EVERY) {
        await writer.add([], true);
        c.offset = next;
        c.splitter = splitter.state;
        writer.sinceCheckpoint = 0;
        await opts.checkpoint({ ...c });
      }
    }
    await writer.add(splitter.end(), true);
  } catch (err) {
    if (err instanceof Superseded) return "superseded";
    throw err;
  }
  return finish(deps, tenantId, documentId, c, opts);
}

/** The first reading: the hash of the content as stored, and whether it seems to steer an AI (ADR 0395). */
async function firstReading(lines: LineSource): Promise<{ hash: string; suspected: boolean }> {
  const hasher = new ContentHasher();
  let suspected = false;
  for await (const { line } of lines(0)) {
    // Places aren't content: the same text keeps its hash and its analysis (ADR 0511).
    if (locationOf(line)) continue;
    suspected ||= instructionsSuspected(line);
    hasher.update(stripInvisible(line));
    hasher.update("\n");
  }
  return { hash: hasher.digest(), suspected };
}

/** Unchanged content keeps where it stood; changed content makes the document `processing`. */
async function begin(
  sql: Sql,
  tenantId: string,
  documentId: string,
  hash: string,
): Promise<"changed" | "unchanged" | "empty"> {
  return withTenant(sql, { tenantId }, async (tx) => {
    const [doc] = await tx<(Findings & { contentHash: string | null; analysedAt: Date | null; held: boolean })[]>`
      select content_hash, analysed_at, personal_data, sensitivity, restricted, access_known, decision, instructions_suspected, held,
        coalesce((redactions->>'partial')::boolean, false) as people_partial,
        coalesce(status_reason = 'structure_leak', false) as structure_leak
      from knowledge_documents where id = ${documentId} for update
    `;
    if (!doc) return "empty";
    if (doc.contentHash !== hash) {
      await tx`update knowledge_documents set status = 'processing', status_reason = null, updated_at = now() where id = ${documentId}`;
      return "changed";
    }
    const status = doc.held ? "quarantined" : doc.analysedAt ? settledStatus(doc) : "pending";
    await tx`
      update knowledge_documents set status = ${status}, status_reason = case when status = ${status} then status_reason end,
        progress = null, updated_at = now() where id = ${documentId}
    `;
    return "unchanged";
  });
}

/**
 * This intake takes the document: its token goes on the document, and passages from where it goes
 * on are deleted (all of them on a first run), in batches. False when a newer intake took it.
 */
async function claim(sql: Sql, tenantId: string, documentId: string, c: StoreCheckpoint): Promise<boolean> {
  const taken = await withTenant(sql, { tenantId }, async (tx) => {
    const [row] = await tx`
      update knowledge_documents set intake_token = ${c.token}
      where id = ${documentId} and (intake_token is null or intake_token = ${c.token} or ${c.seq === 0})
      returning id
    `;
    return Boolean(row);
  });
  if (!taken) return false;
  for (;;) {
    const gone = await withTenant(
      sql,
      { tenantId },
      (tx) => tx`
        delete from knowledge_document_chunks where id in (
          select id from knowledge_document_chunks where document_id = ${documentId} and seq >= ${c.seq} limit 5000
        )
      `,
    );
    if (gone.count < 5000) return true;
  }
}

/** What the document may still hold: the organisation's storage limit less its other documents. */
async function storageRoom(deps: Deps, tenantId: string, documentId: string): Promise<number> {
  return withTenant(deps.sql, { tenantId }, async (tx) => {
    const { storageMb } = await knowledgeLimits(tx, tenantId, deps.limits);
    const [r] = await tx<{ others: string | null }[]>`
      select sum(stored_bytes)::text as others from knowledge_documents where id <> ${documentId}
    `;
    return storageMb * 1024 * 1024 - Number(r?.others ?? 0);
  });
}

/** Thrown when a newer intake took the document while this one was writing. */
export class Superseded extends Error {}

/** Passages in blocks of BLOCK, each block sealed and written in one short transaction. */
class Writer {
  private pending: Passage[] = [];
  /** Passages taken since the last checkpoint, and where reading stands (for the progress). */
  sinceCheckpoint = 0;
  position = 0;

  private readonly tenantId: string;
  private readonly documentId: string;
  private readonly c: StoreCheckpoint;
  private readonly lang: string;
  private readonly room: number;
  private readonly total: number | null;

  constructor(
    private readonly deps: Deps,
    o: { tenantId: string; documentId: string; c: StoreCheckpoint; lang: string; room: number; total: number | null },
  ) {
    this.tenantId = o.tenantId;
    this.documentId = o.documentId;
    this.c = o.c;
    this.lang = o.lang;
    this.room = o.room;
    this.total = o.total;
  }

  /** Takes passages; `all` writes what waits, a last short block too. */
  async add(passages: Passage[], all = false): Promise<void> {
    this.pending.push(...passages);
    this.sinceCheckpoint += passages.length;
    while (this.pending.length >= BLOCK || (all && this.pending.length))
      await this.write(this.pending.splice(0, BLOCK));
  }

  private async write(block: Passage[]): Promise<void> {
    const { sql, keyring } = this.deps;
    const c = this.c;
    // Past the storage limit nothing more is kept, only counted.
    if (c.full) {
      c.cut += block.length;
      return;
    }
    await withTenant(sql, { tenantId: this.tenantId }, async (tx) => {
      const rows = [];
      let bytes = c.bytes;
      for (const p of block) {
        const sealed = await keyring.encrypt(tx, this.tenantId, F_TEXT, p.text);
        const size = Buffer.byteLength(sealed) + Buffer.byteLength(p.heading);
        if (bytes + size > this.room) break;
        bytes += size;
        rows.push({
          seq: c.seq + rows.length,
          heading: p.heading,
          sealed,
          plain: `${p.heading} ${p.text}`,
          vector: p.vector !== false,
          location: p.location ?? null,
        });
      }
      const inserted = rows.length
        ? await tx`
            insert into knowledge_document_chunks (tenant_id, document_id, seq, heading, text, lang, tsv, vector, location)
            select ${this.tenantId}, ${this.documentId}, x.seq, x.heading, x.sealed, ${this.lang}::regconfig, to_tsvector(${this.lang}::regconfig, x.plain), x.vector, x.location
            from jsonb_to_recordset(${tx.json(rows as unknown as postgres.JSONValue)}) as x(seq int, heading text, sealed text, plain text, vector boolean, location jsonb)
            where exists (select 1 from knowledge_documents where id = ${this.documentId} and intake_token = ${c.token})
          `
        : null;
      if (inserted && inserted.count === 0) throw new Superseded();
      c.seq += rows.length;
      c.cut += block.length - rows.length;
      c.bytes = bytes;
      if (rows.length < block.length) c.full = true;
      const progress: Progress | null = this.total ? { unit: "bytes", done: this.position, total: this.total } : null;
      await tx`
        update knowledge_documents set stored_bytes = ${bytes}, progress = ${progress ? tx.json(progress as unknown as postgres.JSONValue) : null}
        where id = ${this.documentId} and intake_token = ${c.token}
      `;
    });
  }
}

/** The last passage is in: the document is ready for the analysis (or waits for an administrator). */
async function finish(
  deps: Deps,
  tenantId: string,
  documentId: string,
  c: StoreCheckpoint,
  opts: Options,
): Promise<StoreResult> {
  const language = opts.language;
  // Past the storage, passages are what was left out; else rows past the most per sheet.
  const cut = c.cut
    ? { n: c.cut, reason: "limit_storage" }
    : opts.readerCut
      ? { n: opts.readerCut.count, reason: opts.readerCut.reason }
      : null;
  return withTenant(deps.sql, { tenantId }, async (tx) => {
    const gaps = tx.json((opts.gaps ?? []) as unknown as postgres.JSONValue);
    const [doc] = await tx<{ held: boolean; token: string | null }[]>`
      select held, intake_token as token from knowledge_documents where id = ${documentId} for update
    `;
    if (!doc || doc.token !== c.token) return "superseded";
    if (!c.seq) {
      // Nothing to keep: empty, or not one passage within the storage limit.
      const reason = c.cut ? "limit_storage" : "empty";
      await tx`
        update knowledge_documents set status = 'skipped', status_reason = ${reason}, stored_bytes = 0, progress = null, intake_token = null,
          content_hash = ${reason === "empty" ? c.hash : null}, etag = case when ${reason === "limit_storage"} then '' else etag end,
          cut_passages = ${c.cut}, cut_reason = null, read_gaps = ${gaps}, updated_at = now()
        where id = ${documentId}
      `;
      return "empty";
    }
    const [twin] = await tx<{ id: string }[]>`
      select id from knowledge_documents where content_hash = ${c.hash} and id <> ${documentId} order by created_at limit 1
    `;
    await tx`
      update knowledge_documents set content_hash = ${c.hash}, stored_bytes = ${c.bytes}, stored_at = now(),
        language = coalesce(${language ?? null}, language), status = ${doc.held ? "quarantined" : "pending"}, status_reason = null,
        decision = null, decided_by = null, decided_at = null, embedded_model = null, instructions_suspected = ${c.suspected},
        cut_passages = ${cut?.n ?? 0}, cut_reason = ${cut?.reason ?? null}, read_gaps = ${gaps}, progress = null, intake_token = null,
        people = null, people_certain = null, special_categories = null, redactions = null,
        people_use = null, clean_title = null, clean_path = null,
        duplicate_of = ${twin?.id ?? null}, attempts = 0, run_after = now(), locked_until = null, updated_at = now()
      where id = ${documentId}
    `;
    return "stored";
  });
}
