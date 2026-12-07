import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { ClamdScanner, ScanResult } from "../security/clamav.js";
import { OFFICE, TEXT, type FileLimits } from "./file-check.js";
import { entryBytes, zipEntries } from "./tables/zip.js";

/**
 * The malware scan of a file of any size (ADR 0475). clamd reads at most 100 MB of one stream
 * (StreamMaxLength, deploy/install-clamav.sh). Up to that a file is scanned whole, as before; past it:
 * - an Office file or spreadsheet (a zip) part by part, each part inflated and, past a block, in blocks;
 * - text, CSV and PDF in blocks of `scanBlockMb` that overlap, so a signature across two blocks is
 *   still whole in one of them;
 * - anything else isn't scanned and so isn't read (`too_large_to_scan`).
 */

/** What clamd scans of one stream (its StreamMaxLength). */
export const SCAN_WHOLE_BYTES = 100 * 1048576;

/** The first verdict that isn't clean, or clean. */
async function each(scans: AsyncIterable<() => Promise<ScanResult>>): Promise<ScanResult> {
  for await (const scan of scans) {
    const result = await scan();
    if (!result.clean) return result;
  }
  return { clean: true };
}

/** A stream of buffers in sessions of at most `max` bytes, each its own iterable. */
async function* sessions(source: AsyncIterable<Buffer>, max: number): AsyncGenerator<AsyncIterable<Buffer>> {
  const it = source[Symbol.asyncIterator]();
  let carry: Buffer | null = null;
  for (;;) {
    const first: IteratorResult<Buffer> = carry ? { value: carry, done: false } : await it.next();
    carry = null;
    if (first.done) return;
    let taken = 0;
    let ended = false;
    yield (async function* () {
      let next: IteratorResult<Buffer> = first;
      while (!next.done) {
        const room = max - taken;
        if (next.value.length > room) {
          yield next.value.subarray(0, room);
          carry = next.value.subarray(room);
          return;
        }
        taken += next.value.length;
        yield next.value;
        if (taken >= max) return;
        next = await it.next();
      }
      ended = true;
    })();
    if (ended && !carry) return;
  }
}

export async function scanFile(
  scanner: ClamdScanner,
  path: string,
  ext: string,
  limits: FileLimits,
  whole = SCAN_WHOLE_BYTES,
): Promise<ScanResult | "too_large_to_scan"> {
  const { size } = await stat(path);
  if (size <= whole) return scanner.scanStream(createReadStream(path, { highWaterMark: 1 << 20 }));
  const block = Math.min(limits.scanBlockMb * 1048576, whole);
  // Blocks overlap by a megabyte (an eighth of a small block), so a signature across two is whole in one.
  const overlap = Math.min(1048576, Math.floor(block / 8));
  if (ext in OFFICE) {
    const unpackedMax = (ext === "docx" || ext === "pptx" ? limits.maxUnpackedMb : limits.maxUnpackedTableMb) * 1048576;
    return each(
      (async function* () {
        for (const entry of zipEntries(path))
          for await (const part of sessions(entryBytes(path, entry, unpackedMax), block))
            yield () => scanner.scanStream(part);
      })(),
    );
  }
  if (TEXT.has(ext) || ext === "pdf")
    return each(
      (async function* () {
        for (let start = 0; start < size; start += block - overlap)
          yield () =>
            scanner.scanStream(
              createReadStream(path, { start, end: Math.min(size, start + block) - 1, highWaterMark: 1 << 20 }),
            );
      })(),
    );
  return "too_large_to_scan";
}
