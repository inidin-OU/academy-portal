/** ZIP archives: a small writer for stored entries and a reader with limits for foreign packages. */

import { inflateRawSync } from "node:zlib";

/** CRC-32 (IEEE), as ZIP requires. */
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** The CRC-32 of a buffer, as ZIP headers carry it. */
export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Minimal ZIP writer (stored entries, no compression): enough for packages
 * made of a few small text files, such as a cmi5 course structure.
 */
export function zip(files: { name: string; data: Buffer | string }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Reads a stored (uncompressed) ZIP back: for tests and round-trip checks. */
export function unzipStored(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extra = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString("utf8");
    const start = p + 30 + nameLen + extra;
    out.set(name, buf.subarray(start, start + size));
    p = start + size;
  }
  return out;
}

/** Why an archive was refused; its message names the file where there is one. */
export class ZipError extends Error {}

/** One unpacked file of an archive. */
export interface ZipEntry {
  /** Normalised path inside the archive (forward slashes, no leading slash, no `.` or `..`). */
  name: string;
  data: Buffer;
}

/** One central directory entry: what the archive says about a file, and where the next entry starts. */
interface CentralEntry {
  flags: number;
  method: number;
  crc: number;
  csize: number;
  usize: number;
  madeBy: number;
  external: number;
  localOffset: number;
  rawName: string;
  next: number;
}

/** The end of central directory record's offset: searched in the last 22..65557 bytes; -1 when there is none. */
function findEocd(buf: Buffer): number {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

/** Reads the central directory entry at `p` (its 46 fixed bytes are known to be there). */
function centralEntry(buf: Buffer, p: number): CentralEntry {
  const nameLen = buf.readUInt16LE(p + 28);
  const extraLen = buf.readUInt16LE(p + 30);
  const commentLen = buf.readUInt16LE(p + 32);
  return {
    flags: buf.readUInt16LE(p + 8),
    method: buf.readUInt16LE(p + 10),
    crc: buf.readUInt32LE(p + 16),
    csize: buf.readUInt32LE(p + 20),
    usize: buf.readUInt32LE(p + 24),
    madeBy: buf.readUInt16LE(p + 4) >> 8,
    external: buf.readUInt32LE(p + 38),
    localOffset: buf.readUInt32LE(p + 42),
    rawName: buf.subarray(p + 46, p + 46 + nameLen).toString("utf8"),
    next: p + 46 + nameLen + extraLen + commentLen,
  };
}

/** The entry's normalised path; refuses absolute paths, drive letters, backslashes, NUL and `..`. */
function safeName(rawName: string): string {
  if (rawName.includes("\\") || rawName.startsWith("/") || /^[a-zA-Z]:/.test(rawName) || rawName.includes("\0"))
    throw new ZipError(`unsafe path: ${rawName}`);
  const parts = rawName.split("/").filter((s) => s !== "" && s !== ".");
  if (parts.some((s) => s === "..")) throw new ZipError(`unsafe path: ${rawName}`);
  return parts.join("/");
}

/** The entry's unpacked bytes, read from its local header; refuses damage, unknown methods and a wrong size or CRC. */
function entryData(buf: Buffer, e: CentralEntry, name: string): Buffer {
  const { localOffset, csize, usize, method, crc } = e;
  if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50)
    throw new ZipError("damaged archive");
  const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
  const raw = buf.subarray(start, start + csize);
  if (raw.length !== csize) throw new ZipError("damaged archive");
  let data: Buffer;
  if (method === 0) data = Buffer.from(raw);
  else if (method === 8) {
    try {
      data = inflateRawSync(raw, { maxOutputLength: usize + 1 });
    } catch {
      throw new ZipError(`${name} could not be unpacked`);
    }
  } else throw new ZipError(`${name}: compression method ${method} is not supported`);
  if (data.length !== usize || crc32(data) !== crc) throw new ZipError(`${name} does not match its checksum`);
  return data;
}

/**
 * Reads a ZIP archive (stored and deflated entries) with limits, for packages of foreign content
 * such as SCORM: refuses absolute paths, `..`, drive letters and backslashes (no zip slip),
 * symbolic links, encrypted entries, ZIP64, more entries or more unpacked bytes than allowed, and
 * entries whose unpacked size or CRC does not match what the archive claims (no zip bombs).
 */
export function unzip(
  buf: Buffer,
  limits: { maxEntries: number; maxBytes: number; maxEntryBytes: number },
): ZipEntry[] {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new ZipError("not a ZIP archive");
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new ZipError("ZIP64 archives are not supported");
  if (count > limits.maxEntries) throw new ZipError(`more than ${limits.maxEntries} files`);
  if (cdOffset + cdSize > buf.length) throw new ZipError("damaged archive");
  const out: ZipEntry[] = [];
  const seen = new Set<string>();
  let total = 0;
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError("damaged archive");
    const e = centralEntry(buf, p);
    const { rawName, usize } = e;
    p = e.next;
    if (e.flags & 0x1) throw new ZipError("encrypted archives are not supported");
    // Unix symbolic links (made on Unix, mode S_IFLNK).
    if (e.madeBy === 3 && ((e.external >>> 16) & 0o170000) === 0o120000)
      throw new ZipError(`symbolic link: ${rawName}`);
    if (rawName.endsWith("/")) continue;
    const name = safeName(rawName);
    if (!name || seen.has(name.toLowerCase())) throw new ZipError(`duplicate or empty path: ${rawName}`);
    seen.add(name.toLowerCase());
    if (usize > limits.maxEntryBytes) throw new ZipError(`${name} is too large`);
    total += usize;
    if (total > limits.maxBytes) throw new ZipError("the unpacked package is too large");
    out.push({ name, data: entryData(buf, e, name) });
  }
  return out;
}
