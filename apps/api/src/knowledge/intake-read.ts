// Reading one received knowledge file: its text by the reader, its pictures described, what was cut said.
import type { KnowledgeLimits, KnowledgeReadGap, TranscriptSegment } from "@academy/contracts";
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Keyring } from "../crypto/keyring.js";
import type { Sql } from "../db/client.js";
import { ProcessError, extractAudio, probe, run, type ProbeResult } from "../media/ffmpeg.js";
import { ScannerUnavailable, type ClamdScanner, type ScanResult } from "../security/clamav.js";
import type { ObjectStore } from "../storage/store.js";
import { TEXT_TYPES, deadlineFor, extensionOf, type Docling, type DoclingRead } from "./docling.js";
import { pdfInBatches, type PdfBatchOptions } from "./pdf-batches.js";
import { copyProtectedConfirmed } from "./copy-protected.js";
import { checkFileAt } from "./file-check-path.js";
import { scanFile } from "./scan-large.js";
import { fileLimits, type FileLimits } from "./file-check.js";
import { pictureKeeper } from "./own-pictures.js";
import { addGap, placeholders } from "./read-gaps.js";
import { counted, placed, slideNotes } from "./read-whole.js";
import { TABLE_TYPES, readTable, type TableOutcome } from "./tables/read-table.js";
import {
  PICTURE_TYPES,
  countEmbedded,
  describeEmbedded,
  pictureText,
  redraw,
  type PictureDescriber,
} from "./pictures.js";
import { AUDIO_TYPES, VIDEO_TYPES, transcriptMarkdown, type RecordingTranscriber, type SeenAt } from "./recordings.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * Reading one received file (ADR 0393, 0394, 0398, 0399), from disk (ADR 0472): its bytes checked
 * against its name, the malware scan streamed from the file, pictures drawn anew, recordings heard,
 * and the rest through Docling, which is sent the file without it being read into memory. Text
 * files and Docling's Markdown stay on disk (`markdownFile`) for the intake to cut in blocks.
 */

export interface Log {
  warn(obj: unknown, msg?: string): void;
}

/** What reading a file came to: its text (or the file holding it), or why it wasn't read. */
export type ReadOutcome =
  | { markdown: string; language?: string }
  | { markdownFile: string; language?: string; readerCut?: ReaderCut; gaps?: KnowledgeReadGap[] }
  | { skipped: string }
  | { retry: "scanner_unavailable" }
  | { malware: string };

/** What a reader didn't keep: rows past the most per sheet, pages past the most per PDF (ADR 0473, 0474). */
export interface ReaderCut {
  reason: "limit_rows" | "limit_pages";
  count: number;
}

export interface ReadDeps {
  sql: Sql;
  keyring: Keyring;
  docling: Docling | null;
  log: Log;
  limits: KnowledgeLimits;
  maxFileBytes?: number;
  scanner?: ClamdScanner | null;
  scanRequired?: boolean;
  store?: ObjectStore | null;
}

/** A received file: whose (null: the platform's own), where it lies, its name, and its document. */
export interface Received {
  tenantId: string | null;
  path: string;
  name: string;
  documentId?: string;
}

export interface ReadContext {
  deps: ReadDeps;
  describer: PictureDescriber | null;
  transcriber: RecordingTranscriber | null;
  /** Where temporary files go (stills of a film). */
  dir: string;
}

/**
 * What a received file says, once it passed every check. An organisation's file (with `tenantId`)
 * also has its pictures described by its model and its recordings heard; the platform's own files
 * are read as text only and come back as a string (`asText`). Deletes only what it made itself.
 */
export async function readReceived(
  ctx: ReadContext,
  file: Received,
  log: Record<string, unknown>,
  opts: { asText?: boolean; pdf?: Pick<PdfBatchOptions, "resume" | "onBatch"> } = {},
): Promise<ReadOutcome> {
  const { deps } = ctx;
  const { path, name } = file;
  const ext = extensionOf(name);
  const limits = await fileLimits(deps.sql, deps.maxFileBytes ?? 50 * 1048576);
  const refused = await refusal(deps.sql, file, ext, limits);
  if (refused) return { skipped: refused };
  const scanned = await scan(deps, file, limits, log);
  if (scanned) return scanned;
  if (AUDIO_TYPES.includes(ext) || VIDEO_TYPES.includes(ext)) return recording(ctx, file, limits);
  // Tables by the platform's own reader, row by row (ADR 0473), with or without Docling.
  if (TABLE_TYPES.includes(ext)) {
    const read = await readTable(path, ext, limits, ctx.dir, {
      failed: (failure) =>
        deps.log.warn({ ...log, ...failure }, "knowledge: the table reader stopped without reading the table"),
    });
    return tableOutcome(read, opts.asText);
  }
  // Text is taken as it is, straight from the file.
  if (TEXT_TYPES.includes(ext))
    return opts.asText ? { markdown: await readFile(path, "utf8") } : { markdownFile: path };
  // A long PDF in batches of pages, each a checkpoint (ADR 0474); a short one, or one whose pages
  // can't be counted, whole.
  if (ext === "pdf" && !opts.asText) {
    const batched = await pdfInBatches(ctx.deps.docling!, file, limits, {
      ...opts.pdf,
      large: await isLarge(ctx, path, limits),
      describe:
        ctx.describer && file.tenantId ? { tenantId: file.tenantId, describer: ctx.describer, context: name } : null,
    });
    if (batched) return { markdownFile: batched.markdownFile, readerCut: batched.cut ?? undefined, gaps: batched.gaps };
  }
  // The platform's own files are read as plain text, without places.
  const read = await throughDocling(ctx, file, limits, !opts.asText);
  if ("skipped" in read) return read;
  if (opts.asText) return { markdown: read.markdown };
  const out = `${path}.md`;
  await writeFile(out, read.markdown, { mode: 0o600 });
  return { markdownFile: out, gaps: read.gaps };
}

/**
 * Why the byte check refuses a file, or null; a copy-protected PDF is read once its organisation
 * confirmed its rights to it (ADR 0534).
 */
async function refusal(sql: Sql, file: Received, ext: string, limits: FileLimits): Promise<string | null> {
  const refused = await checkFileAt(file.path, ext, limits);
  if (refused !== "copy_protected" || !file.tenantId || !file.documentId) return refused;
  return (await copyProtectedConfirmed(sql, file.tenantId, file.documentId)) ? null : refused;
}

/** A table's Markdown on disk, or as text for the platform's own files. */
async function tableOutcome(read: TableOutcome, asText?: boolean): Promise<ReadOutcome> {
  if ("skipped" in read) return read;
  if (asText) return { markdown: await readFile(read.markdownFile, "utf8") };
  return { markdownFile: read.markdownFile, readerCut: read.cut ?? undefined, gaps: read.gaps };
}

/** A recording or a film: what was said and shown, by the organisation's own speech recognition (ADR 0399). */
async function recording(ctx: ReadContext, file: Received, limits: FileLimits): Promise<ReadOutcome> {
  const { tenantId, name } = file;
  if (!tenantId) return { skipped: "no_speech_recognition" };
  const heard = await hear(ctx, { ...file, tenantId }, limits, VIDEO_TYPES.includes(extensionOf(name)));
  if (typeof heard === "string") return { skipped: heard };
  const transcript = transcriptMarkdown(name, heard.segments, heard.seen);
  return transcript ? { markdown: transcript, language: heard.language ?? undefined } : { skipped: "empty" };
}

/**
 * The malware scan (ADR 0394), streamed from the file: with a scanner set up, no file is read
 * without its verdict. In production none set up is a fault: the file waits.
 */
async function scan(
  deps: ReadDeps,
  file: Received,
  limits: FileLimits,
  log: Record<string, unknown>,
): Promise<ReadOutcome | null> {
  if (!deps.scanner && deps.scanRequired) {
    deps.log.warn(log, "knowledge: no malware scanner is set up; the file waits");
    return { retry: "scanner_unavailable" };
  }
  if (!deps.scanner) return null;
  let result: ScanResult | "too_large_to_scan";
  try {
    // A file past the scanner's limit in parts or blocks (ADR 0475).
    result = await scanFile(deps.scanner, file.path, extensionOf(file.name), limits);
  } catch (err) {
    if (!(err instanceof ScannerUnavailable)) throw err;
    deps.log.warn({ err, ...log }, "knowledge: the malware scanner didn't answer; the file waits");
    return { retry: "scanner_unavailable" };
  }
  if (result === "too_large_to_scan") return { skipped: "too_large_to_scan" };
  if (result.clean) return null;
  if (result.limit) return { skipped: "unpacked_too_large" };
  deps.log.warn({ ...log, signature: result.signature }, "knowledge: malware found in a file; it was deleted unread");
  return { malware: result.signature ?? "unknown" };
}

/**
 * Docling's Markdown of a file: pictures drawn anew first, and described by the organisation's model
 * (ADR 0398); with `places`, a PDF's pages and a presentation's slides marked, and what wasn't read
 * counted (ADR 0511).
 */
async function throughDocling(
  ctx: ReadContext,
  file: Received,
  limits: FileLimits,
  places: boolean,
): Promise<DoclingRead | { skipped: string }> {
  const { tenantId, path, name } = file;
  const picture = PICTURE_TYPES.includes(extensionOf(name));
  let content: Buffer | Blob = await openAsBlob(path);
  let readAs = name;
  if (picture) {
    // Pictures are drawn anew: only their pixels reach the reader (ADR 0394).
    const redrawn = await redraw(await readFile(path), limits.maxImageMegapixels * 1_000_000);
    if (!redrawn) return { skipped: "file_type_mismatch" };
    content = redrawn;
    readAs = `${name.replace(/\.[a-z0-9]{1,10}$/i, "")}.png`;
  }
  const describe = tenantId ? ctx.describer : null;
  // A big file gets a deadline by its size and, where there is one, the reader for large files (ADR 0474).
  const size = (await stat(path)).size;
  const count = places ? await counted(path, extensionOf(name)) : null;
  const read = await ctx.deps.docling!.read(content, readAs, {
    // Embedded also without a description: only so can icons and logos be told from knowledge (ADR 0529).
    pictures: !picture,
    timeoutMs: deadlineFor(size),
    large: await isLarge(ctx, path, limits),
    pageBreaks: Boolean(count),
  });
  let markdown = read.markdown;
  const gaps = [...read.gaps];
  if (describe && tenantId) {
    const seen = await described(ctx, { ...file, tenantId }, limits, {
      markdown,
      picture: picture ? (content as Buffer) : null,
    });
    markdown = seen.markdown;
    addGap(gaps, "pictures_unread", seen.unread);
  }
  // Pictures not described are counted, icons and logos aside; placeholders weren't read either (a
  // picture file is itself the picture).
  if (!picture) {
    const left = await countEmbedded(markdown, limits.maxImageMegapixels * 1_000_000);
    markdown = left.markdown;
    addGap(gaps, "pictures_unread", left.unread + placeholders(markdown));
  }
  const notes = count?.unit === "slide" ? await slideNotes(path) : null;
  return { ...placed(markdown, count, gaps, { failed: read.failedPages, notes }), failedPages: read.failedPages };
}

/** Whether a file goes to the reader for large files: from the platform's size for them, where there is one. */
async function isLarge(ctx: ReadContext, path: string, limits: FileLimits): Promise<boolean> {
  return Boolean(ctx.deps.docling?.hasLarge) && (await stat(path)).size >= limits.largeFileMb * 1048576;
}

/** Docling's Markdown with what its pictures (or the picture file itself) show, by the organisation's model. */
async function described(
  ctx: ReadContext,
  file: Received & { tenantId: string },
  limits: FileLimits,
  read: { markdown: string; picture: Buffer | null },
): Promise<{ markdown: string; unread: number }> {
  const { deps } = ctx;
  const describe = ctx.describer!;
  // Own material keeps its pictures with its index (ADR 0409).
  const keep =
    file.documentId && deps.store
      ? await pictureKeeper({ sql: deps.sql, keyring: deps.keyring, store: deps.store }, file.tenantId, file.documentId)
      : null;
  if (read.picture) {
    // A picture file: what it shows, then the text Docling read from it.
    const note = limits.maxPictures > 0 ? await describe(file.tenantId, read.picture, file.name) : null;
    if (!note || note.kind === "decoration" || !note.description.trim()) return { markdown: read.markdown, unread: 0 };
    const kept = keep
      ? await keep(read.picture, note, 0).catch(
          warnIgnored(
            "knowledge.picture-keep",
            "a picture of a knowledge file couldn't be kept: only its description stays",
            null,
          ),
        )
      : null;
    return { markdown: `${pictureText(note, kept)}\n\n${read.markdown}`, unread: 0 };
  }
  const pictures = {
    tenantId: file.tenantId,
    context: file.name,
    describe,
    max: limits.maxPictures,
    maxPixels: limits.maxImageMegapixels * 1_000_000,
    keep,
  };
  return describeEmbedded(read.markdown, pictures);
}

/**
 * What a recording says: its sound taken out by ffmpeg as mono 16 kHz MP3 next to it, heard, and
 * both deleted. A reason instead when it can't be heard.
 */
async function hear(
  ctx: ReadContext,
  file: Received & { tenantId: string },
  limits: FileLimits,
  film: boolean,
): Promise<{ segments: TranscriptSegment[]; seen: SeenAt[]; language: string | null } | string> {
  const info = await probed(file.path, film, limits);
  if (typeof info === "string") return info;
  // A film needs a describer for what it shows, a sound recording a transcriber for what is said.
  const describe = film && info.hasVideo && limits.maxPictures > 0 ? ctx.describer : null;
  const transcribe = info.hasAudio ? ctx.transcriber : null;
  if (!describe && !transcribe) return "no_speech_recognition";
  const heard = transcribe ? await transcribed(file, transcribe) : null;
  const seen = describe ? await stills(ctx, file, info, limits, describe) : [];
  if (!heard && !seen.length) return transcribe ? "no_speech_recognition" : "empty";
  return { segments: heard?.segments ?? [], seen, language: heard?.language ?? null };
}

/** What ffmpeg says of a recording; a reason when it isn't one, or too long. */
async function probed(path: string, film: boolean, limits: FileLimits): Promise<ProbeResult | string> {
  let info: ProbeResult;
  try {
    info = await probe(path);
  } catch (err) {
    // No ffmpeg on this node is ours, not the file's: it is asked for again on the next sync.
    if (err instanceof ProcessError && /could not start/.test(err.message)) throw err;
    return "file_type_mismatch";
  }
  if (film ? !info.hasVideo && !info.hasAudio : !info.hasAudio) return "file_type_mismatch";
  return info.durationMs > limits.maxMediaMinutes * 60_000 ? "media_too_long" : info;
}

/** What is said: the sound taken out as MP3 next to the file, heard, and deleted. */
async function transcribed(
  file: Received & { tenantId: string },
  transcribe: RecordingTranscriber,
): Promise<{ segments: TranscriptSegment[]; language: string | null } | null> {
  const sound = `${file.path}.mp3`;
  try {
    await extractAudio(file.path, sound);
    return await transcribe(file.tenantId, sound);
  } finally {
    await rm(sound, { force: true });
  }
}

/**
 * What a film shows: one still every so often (at most `maxPictures`, at least 30 seconds apart),
 * written by ffmpeg into a folder of its own, each different one described like a picture and the
 * folder deleted. Nothing of the film is kept.
 */
async function stills(
  ctx: ReadContext,
  file: Received & { tenantId: string },
  info: ProbeResult,
  limits: FileLimits,
  describe: PictureDescriber,
): Promise<SeenAt[]> {
  const { tenantId, path, name } = file;
  const every = Math.max(30_000, Math.ceil(info.durationMs / limits.maxPictures));
  const dir = await mkdtemp(join(ctx.dir, "stills-"));
  try {
    try {
      await run(
        "ffmpeg",
        // The first frame, then the first after each interval (the fps filter gives none for a short film).
        [
          "-hide_banner",
          "-y",
          "-i",
          path,
          "-an",
          "-vf",
          `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${every / 1000})',scale='min(1280,iw)':-2`,
          "-fps_mode",
          "vfr",
          "-frames:v",
          String(limits.maxPictures),
          join(dir, "s%04d.png"),
        ],
        { timeoutMs: 20 * 60_000 },
      );
    } catch (err) {
      // No stills is no reason to lose what was said.
      ctx.deps.log.warn({ err }, "knowledge: stills of a film could not be taken");
      return [];
    }
    const files = (await readdir(dir)).filter((f) => f.endsWith(".png")).sort();
    const seen: SeenAt[] = [];
    const done = new Set<string>();
    for (const [i, f] of files.entries()) {
      const png = await readFile(join(dir, f));
      const hash = createHash("sha256").update(png).digest("hex");
      if (done.has(hash)) continue;
      done.add(hash);
      const note = await describe(tenantId, png, name);
      if (note && note.kind !== "decoration" && note.description.trim())
        seen.push({ atMs: i * every, text: pictureText(note).replace("> Picture", "> Seen") });
    }
    return seen;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A file's size in bytes, for the progress shown while it is cut. */
export const sizeOf = async (path: string) => (await stat(path)).size;
