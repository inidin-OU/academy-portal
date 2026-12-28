// The malware scan of uploads with ClamAV: a file found or not scanned where required is deleted.
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { HttpError } from "../errors.js";
import { probe } from "../media/ffmpeg.js";
import type { ObjectStore } from "../storage/store.js";
import { ScannerUnavailable, type ClamdScanner } from "./clamav.js";
import { pipeOn } from "../storage/streams.js";
import { ignoreDeleteFailure } from "../logging/ignored.js";

/**
 * Every file people upload is scanned for malware (ADR 0407), as the knowledge sources' files are
 * (ADR 0394): pictures, documents, course files, ticket attachments, packages. With a scanner set up
 * (production), nothing is kept without its verdict:
 * - malware: refused (422 `malware_found`), and what was stored is deleted;
 * - the scanner doesn't answer: refused (503 `scan_unavailable`), the person tries again later;
 * - past what the scanner reads (100 MB): its first 100 MB are scanned; a recording or a film is
 *   then taken (they are played, not opened), logged as scanned only in part. A recording is known
 *   by its first bytes and, where the scanner is required (production), by ffprobe finding a sound
 *   or picture stream in it: a file that only starts like a film is refused like
 *   anything else (413 `too_large_to_scan`).
 * Without a scanner, files pass in development and tests; in production an upload is refused
 * (503 `scanner_missing`) and the server status opens a ticket and shows it.
 */

interface Log {
  warn(obj: unknown, msg?: string): void;
}

/** What the scanner reads of one file (clamd's StreamMaxLength, deploy/install-clamav.sh). */
export const SCAN_MAX_BYTES = 100 * 1024 * 1024;

let scanner: ClamdScanner | null = null;
let required = false;
let log: Log = { warn: () => {} };

/** Uploads are scanned from now on (set once at start-up where ClamAV runs); `required` in production. */
/** What this node's scanner reads of one file; tests set less than clamd's 100 MB, so their large files stay small. */
let scanMax = SCAN_MAX_BYTES;

export function scanUploadsWith(
  s: ClamdScanner | null,
  l?: Log,
  options: { required?: boolean; maxBytes?: number } = {},
): void {
  scanMax = options.maxBytes ?? SCAN_MAX_BYTES;
  scanner = s;
  required = options.required ?? false;
  if (l) log = l;
}

/** Production without a scanner: nothing is kept unscanned, the person hears that something went wrong. */
function refuseUnscanned(where: string): HttpError {
  log.warn({ where }, "upload: no malware scanner is set up; the upload was refused");
  return new HttpError(
    503,
    "scanner_missing",
    "uploads can't be checked for malware right now: try again later, and if it happens again, contact the support",
  );
}

/**
 * The malware scanner's state, for the server status: fine, not set up where it must be, not
 * answering, or not needed (development, tests).
 */
export async function scannerState(): Promise<"ok" | "off" | "down" | "not_needed"> {
  if (!scanner) return required ? "off" : "not_needed";
  try {
    await scanner.scan(Buffer.from("academy server status: is the scanner there?"));
    return "ok";
  } catch (err) {
    if (err instanceof ScannerUnavailable) return "down";
    throw err;
  }
}

/** Whether uploads are scanned on this node. */
export const uploadsScanned = () => scanner !== null;

/** A recording or a film by its first bytes: MP4/QuickTime/M4A, WAV, MP3, Ogg, FLAC, WebM/Matroska. */
export function isRecording(head: Buffer): boolean {
  const at = (o: number, s: string) => head.subarray(o, o + s.length).toString("latin1") === s;
  return (
    ["ftyp", "moov", "mdat", "wide"].some((a) => at(4, a)) ||
    (at(0, "RIFF") && at(8, "WAVE")) ||
    at(0, "ID3") ||
    (head.length > 2 && head[0] === 0xff && (head[1]! & 0xe0) === 0xe0) ||
    at(0, "OggS") ||
    at(0, "fLaC") ||
    (head.length > 4 && head.readUInt32BE(0) === 0x1a45dfa3)
  );
}

async function decide(
  result: Awaited<ReturnType<ClamdScanner["scan"]>>,
  head: Buffer,
  where: string,
  media?: () => Promise<boolean>,
): Promise<void> {
  if (result.clean) return;
  if (result.limit) {
    if (isRecording(head) && (!media || (await media()))) {
      log.warn(
        { where },
        "upload: a recording past the malware scanner's limit was taken, scanned only in its first part",
      );
      return;
    }
    throw new HttpError(
      413,
      "too_large_to_scan",
      "the file is larger than the malware scanner reads; only recordings and films may be larger",
    );
  }
  log.warn({ where, signature: result.signature }, "upload: malware found; the file was refused");
  throw new HttpError(422, "malware_found", "the malware scanner found malware in the file; it was not kept");
}

/** Whether ffprobe finds a sound or picture stream in the file (a real recording, not only its first bytes). */
async function playable(path: string): Promise<boolean> {
  try {
    await probe(path);
    return true;
  } catch {
    return false;
  }
}

/** The scanner's verdict on what it reads of a large file: its first part; `limit` when that part is clean. */
async function scanHead(
  read: () => Promise<Buffer | Readable | null>,
  where: string,
): Promise<Awaited<ReturnType<ClamdScanner["scan"]>>> {
  const part = await read();
  if (!part) return { clean: false, signature: "size", limit: true };
  let result;
  try {
    result = Buffer.isBuffer(part) ? await scanner!.scan(part) : await scanner!.scanStream(part);
  } catch (err) {
    if (!Buffer.isBuffer(part)) part.destroy();
    if (!(err instanceof ScannerUnavailable)) throw err;
    log.warn({ err, where }, "upload: the malware scanner didn't answer; the upload was refused");
    throw new HttpError(
      503,
      "scan_unavailable",
      "the malware scanner isn't available right now: try again in a few minutes",
    );
  }
  return result.clean ? { clean: false, signature: "size", limit: true } : result;
}

/** The first `max` bytes of a stream. */
function firstPart(body: Readable, max: number): Readable {
  let seen = 0;
  const out = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      if (seen >= max) return cb();
      const take = chunk.subarray(0, max - seen);
      seen += take.length;
      cb(null, take);
      if (seen >= max) {
        body.unpipe(out);
        body.destroy();
        out.end();
      }
    },
  });
  // A source that fails before the head is read fails the scan, not the process (ADR 0519).
  return pipeOn(body, out);
}

/** Scans an upload held in memory; throws when it may not be kept. */
export async function scanUpload(data: Buffer, where: string): Promise<void> {
  if (!scanner) {
    if (required) throw refuseUnscanned(where);
    return;
  }
  if (data.length > scanMax) {
    const verdict = await scanHead(async () => data.subarray(0, scanMax), where);
    return decide(
      verdict,
      data.subarray(0, 64),
      where,
      required
        ? async () => {
            const file = join(tmpdir(), `academy-scan-${randomUUID()}`);
            try {
              await writeFile(file, data);
              return await playable(file);
            } finally {
              await rm(file, { force: true });
            }
          }
        : undefined,
    );
  }
  let result;
  try {
    result = await scanner.scan(data);
  } catch (err) {
    if (!(err instanceof ScannerUnavailable)) throw err;
    log.warn({ err, where }, "upload: the malware scanner didn't answer; the upload was refused");
    throw new HttpError(
      503,
      "scan_unavailable",
      "the malware scanner isn't available right now: try again in a few minutes",
    );
  }
  await decide(result, data.subarray(0, 64), where);
}

/**
 * Scans an upload that was streamed into the store, reading it back as a stream; deletes it from the
 * store before throwing when it may not be kept.
 */
export async function scanStoredUpload(store: ObjectStore, key: string, bytes: number, where: string): Promise<void> {
  if (!scanner) {
    if (!required) return;
    await store.deletePrefix(key).catch(ignoreDeleteFailure);
    throw refuseUnscanned(where);
  }
  const head = await firstBytes(store, key);
  try {
    if (bytes > scanMax) {
      const verdict = await scanHead(async () => {
        const body = await store.get(key);
        return body && firstPart(body, scanMax);
      }, where);
      return await decide(verdict, head, where, required ? async () => store.withLocalFile(key, playable) : undefined);
    }
    const body = await store.get(key);
    if (!body) return;
    let result;
    try {
      result = await scanner.scanStream(body);
    } catch (err) {
      body.destroy();
      if (!(err instanceof ScannerUnavailable)) throw err;
      log.warn({ err, where }, "upload: the malware scanner didn't answer; the upload was refused");
      throw new HttpError(
        503,
        "scan_unavailable",
        "the malware scanner isn't available right now: try again in a few minutes",
      );
    }
    await decide(result, head, where);
  } catch (err) {
    await store.deletePrefix(key).catch(ignoreDeleteFailure);
    throw err;
  }
}

async function firstBytes(store: ObjectStore, key: string): Promise<Buffer> {
  const body = await store.get(key);
  if (!body) return Buffer.alloc(0);
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    parts.push(chunk as Buffer);
    size += (chunk as Buffer).length;
    if (size >= 64) break;
  }
  body.destroy();
  return Buffer.concat(parts).subarray(0, 64);
}

/**
 * Scans a package (SCORM, cmi5, H5P): the archive whole while the scanner reads it (it unpacks it
 * itself), else each file in it.
 */
export async function scanPackage(
  archive: Buffer,
  files: readonly { name: string; data: Buffer }[],
  where: string,
): Promise<void> {
  if (!scanner) {
    if (required) throw refuseUnscanned(where);
    return;
  }
  if (archive.length <= scanMax) {
    try {
      return await scanUpload(archive, where);
    } catch (err) {
      // Unpacked it is past what the scanner reads: file by file then.
      if (!(err instanceof HttpError && err.code === "too_large_to_scan")) throw err;
    }
  }
  for (const f of files) await scanUpload(f.data, `${where}: ${f.name}`);
}
