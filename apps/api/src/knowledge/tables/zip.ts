import { closeSync, createReadStream, fstatSync, openSync, readSync } from "node:fs";
import { Transform, pipeline, type Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";

/**
 * The parts of a zip (XLSX, ODS) read one by one from disk (ADR 0473): the central directory says
 * where each starts, and each is inflated as a stream that stops once it passes what the platform
 * lets a part unpack to. The file was checked before (ADR 0393: types, active parts, ratios).
 */

export interface ZipEntry {
  name: string;
  method: number;
  compressed: number;
  size: number;
  /** Where its local header starts. */
  offset: number;
}

export class ZipRefused extends Error {}

/** The entries of a zip's central directory (no Zip64: the file check refuses those). */
export function zipEntries(path: string): ZipEntry[] {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const read = (at: number, length: number) => {
      const out = Buffer.alloc(Math.max(0, Math.min(length, size - at)));
      readSync(fd, out, 0, out.length, at);
      return out;
    };
    const tailAt = Math.max(0, size - 65_557);
    const tail = read(tailAt, size - tailAt);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--)
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    if (eocd < 0) throw new ZipRefused("no central directory");
    const count = tail.readUInt16LE(eocd + 10);
    const dirSize = tail.readUInt32LE(eocd + 12);
    const dirStart = tail.readUInt32LE(eocd + 16);
    if (dirSize > 64 * 1048576) throw new ZipRefused("central directory too large");
    const dir = read(dirStart, dirSize);
    const out: ZipEntry[] = [];
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (p + 46 > dir.length || dir.readUInt32LE(p) !== 0x02014b50) throw new ZipRefused("bad central directory");
      const nameLength = dir.readUInt16LE(p + 28);
      out.push({
        name: dir.subarray(p + 46, p + 46 + nameLength).toString("utf8"),
        method: dir.readUInt16LE(p + 10),
        compressed: dir.readUInt32LE(p + 20),
        size: dir.readUInt32LE(p + 24),
        offset: dir.readUInt32LE(p + 42),
      });
      p += 46 + nameLength + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
    }
    // Where each part's data starts: after its local header, whose name and extra field lengths may differ.
    for (const e of out) {
      const local = read(e.offset, 30);
      if (local.length < 30 || local.readUInt32LE(0) !== 0x04034b50) throw new ZipRefused("bad local header");
      e.offset += 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
    }
    return out;
  } finally {
    closeSync(fd);
  }
}

/** A part's content as a stream of text, refused past `maxBytes` unpacked. */
export function entryText(path: string, entry: ZipEntry, maxBytes: number): Readable {
  const out = entryBytes(path, entry, maxBytes);
  out.setEncoding("utf8");
  return out;
}

/** A part's content as bytes (for the malware scan, ADR 0475), refused past `maxBytes` unpacked. */
export function entryBytes(path: string, entry: ZipEntry, maxBytes: number): Readable {
  if (entry.method !== 0 && entry.method !== 8) throw new ZipRefused(`compression ${entry.method} isn't read`);
  const raw = createReadStream(path, {
    start: entry.offset,
    end: entry.offset + Math.max(entry.compressed, 1) - 1,
    highWaterMark: 1 << 20,
  });
  let out = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      out += chunk.length;
      done(out > maxBytes ? new ZipRefused("a part unpacks into more than the platform allows") : null, chunk);
    },
  });
  // pipeline destroys every stream on an error, so the reader of `limit` sees it.
  const done = () => {};
  if (entry.method === 8) pipeline(raw, createInflateRaw(), limit, done);
  else pipeline(raw, limit, done);
  return limit;
}
