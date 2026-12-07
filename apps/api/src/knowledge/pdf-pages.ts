import { closeSync, createReadStream, openSync, readSync } from "node:fs";
import { constants, inflateSync } from "node:zlib";
import { PDF_ACTIVE, pdfEncrypted, pdfNames } from "./file-check.js";

/**
 * How many pages a PDF has (ADR 0474), read from disk in blocks, never whole: the page tree's
 * `/Count` and the page objects, also those inside compressed object streams (PDF 1.5 and newer).
 * Null when neither says: the file is then read in one piece as before.
 */

const BLOCK = 4 * 1048576;
/** What a block shares with the next, so a dictionary across its end is seen once, in the next. */
const OVERLAP = 64 * 1024;
/** Object streams decoded at most, together: they hold dictionaries, not page contents. */
const OBJECT_STREAM_BUDGET = 256 * 1048576;
const CR = "\r";
const LF = "\n";

const PAGE = /\/Type\s*\/Page(?![A-Za-z])/g;
const PAGES_COUNT = /\/Type\s*\/Pages\b[^>]{0,4000}?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]{0,4000}?\/Type\s*\/Pages\b/g;
const OBJSTM =
  /\/Type\s*\/ObjStm\b[^>]{0,2000}?\/Length\s+(\d+)(?!\s+\d+\s+R)|\/Length\s+(\d+)(?!\s+\d+\s+R)[^>]{0,2000}?\/Type\s*\/ObjStm\b/g;

interface Counts {
  pages: number;
  tree: number;
  /** Something that runs or launches (ADR 0394): scripts, launch actions, embedded files … */
  active: boolean;
  /** An /Encrypt dictionary (ADR 0511). */
  encrypted: boolean;
}

function scan(text: string, upTo: number, counts: Counts): void {
  counts.active ||= pdfNames(text.slice(0, upTo)).some((n) => PDF_ACTIVE.has(n));
  counts.encrypted ||= pdfEncrypted(text.slice(0, upTo));
  for (const m of text.matchAll(PAGE)) if (m.index! < upTo) counts.pages++;
  for (const m of text.matchAll(PAGES_COUNT))
    if (m.index! < upTo) counts.tree = Math.max(counts.tree, Number(m[1] ?? m[2]));
}

/** Where the object streams in a block start, with their lengths (only direct ones, not "n 0 R"). */
function objectStreamsIn(text: string, start: number, upTo: number, streams: { at: number; length: number }[]): void {
  for (const m of text.matchAll(OBJSTM)) {
    if (m.index! >= upTo) continue;
    const s = text.indexOf("stream", m.index! + m[0].length);
    if (s < 0) continue;
    // An object stream with a predictor isn't read here: as in the check of a whole file, it refuses it.
    if (/\/Predictor\s+([2-9]|1\d)/.test(text.slice(Math.max(0, m.index! - 2000), s)))
      streams.push({ at: -1, length: 0 });
    let body = s + 6;
    if (text[body] === CR) body++;
    if (text[body] === LF) body++;
    streams.push({ at: start + body, length: Number(m[1] ?? m[2]) });
  }
}

export async function pdfPageCount(path: string): Promise<number | null> {
  return (await pdfScan(path)).pages;
}

/**
 * A PDF's pages and whether it carries active content, from disk in blocks (ADR 0474, 0475): the
 * check of a whole file (`checkFile`) for a PDF too large to hold. Object streams are decoded as
 * there; one that can't be read refuses the file.
 */
export async function pdfScan(path: string): Promise<{ pages: number | null; active: boolean; encrypted: boolean }> {
  const counts: Counts = { pages: 0, tree: 0, active: false, encrypted: false };
  const streams: { at: number; length: number }[] = [];
  let carry = "";
  let carryAt = 0;
  for await (const chunk of createReadStream(path, { highWaterMark: BLOCK })) {
    const text = carry + (chunk as Buffer).toString("latin1");
    const start = carryAt;
    // Matches starting in the overlap are counted with the next block.
    const upTo = Math.max(0, text.length - OVERLAP);
    scan(text, upTo, counts);
    objectStreamsIn(text, start, upTo, streams);
    carry = text.slice(upTo);
    carryAt = start + upTo;
  }
  scan(carry, carry.length, counts);
  objectStreamsIn(carry, carryAt, carry.length, streams);
  await objectStreams(path, streams, counts);
  // The page tree's count first: page objects count old revisions of an edited file too.
  const n = counts.tree || counts.pages;
  return { pages: n > 0 ? n : null, active: counts.active, encrypted: counts.encrypted };
}

/** The page objects and the page tree inside compressed object streams. */
async function objectStreams(path: string, streams: { at: number; length: number }[], counts: Counts): Promise<void> {
  if (!streams.length) return;
  let budget = OBJECT_STREAM_BUDGET;
  const fd = openSync(path, "r");
  try {
    for (const s of streams) {
      if (s.at < 0 || s.length > 64 * 1048576) {
        counts.active = true;
        continue;
      }
      if (s.length <= 0 || budget <= 0) continue;
      const raw = Buffer.alloc(s.length);
      readSync(fd, raw, 0, s.length, s.at);
      let decoded: Buffer;
      try {
        decoded = inflateSync(raw, {
          maxOutputLength: Math.min(budget, 64 * 1048576),
          finishFlush: constants.Z_SYNC_FLUSH,
        });
      } catch {
        // An object stream that can't be undone holds dictionaries no one can check.
        counts.active = true;
        continue;
      }
      budget -= decoded.length;
      const text = decoded.toString("latin1");
      scan(text, text.length, counts);
    }
  } finally {
    closeSync(fd);
  }
}
