import { closeSync, createReadStream, fstatSync, openSync, readSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { pdfScan } from "./pdf-pages.js";
import {
  BINARY_STARTS,
  ENCRYPTED_PACKAGE,
  OFFICE,
  TEXT,
  checkFile,
  checkZip,
  isOle,
  zipLimits,
  type FileLimits,
  type FileRefusal,
} from "./file-check.js";

/**
 * The byte check of a received file on disk (ADR 0393, 0472), for files of any size: text is read
 * in blocks, an Office file only at its start, its end and its central directory. Other kinds (PDF,
 * pictures, recordings) are read whole as before, within the platform's file limit.
 */
export async function checkFileAt(path: string, ext: string, limits: FileLimits): Promise<FileRefusal | null> {
  if (TEXT.has(ext)) return (await isTextFile(path)) ? null : "file_type_mismatch";
  if (ext in OFFICE) {
    // Three small reads (start, end, central directory): read synchronously, as the zip check is.
    const fd = openSync(path, "r");
    try {
      const size = fstatSync(fd).size;
      const read = (at: number, length: number) => {
        // An Office file's central directory is never this large within the platform's limits.
        if (length > 64 * 1048576) throw new RangeError("central directory too large");
        const out = Buffer.alloc(Math.max(0, Math.min(length, size - at)));
        readSync(fd, out, 0, out.length, at);
        return out;
      };
      // An Office file saved with a password is an OLE file holding the encrypted package (ADR 0511).
      if (isOle(read(0, 8))) return (await holds(path, ENCRYPTED_PACKAGE)) ? "encrypted" : "file_type_mismatch";
      return checkZipSafe(read, size, OFFICE[ext]!, zipLimits(ext, limits));
    } finally {
      closeSync(fd);
    }
  }
  // A PDF too large to hold is checked from disk in blocks (ADR 0475).
  if (ext === "pdf" && (await stat(path)).size > WHOLE_PDF_BYTES) {
    const head = Buffer.alloc(1024);
    const fd = openSync(path, "r");
    try {
      readSync(fd, head, 0, 1024, 0);
    } finally {
      closeSync(fd);
    }
    if (!head.includes("%PDF-")) return "file_type_mismatch";
    const scanned = await pdfScan(path);
    return scanned.encrypted ? "encrypted" : scanned.active ? "active_content" : null;
  }
  return checkFile(await readFile(path), ext, limits);
}

/** Up to this size a PDF is checked in memory as before; larger ones from disk. */
const WHOLE_PDF_BYTES = 256 * 1048576;

function checkZipSafe(
  read: (at: number, length: number) => Buffer,
  size: number,
  folder: string,
  limits: FileLimits,
): FileRefusal | null {
  try {
    return checkZip(read, size, folder, limits);
  } catch (err) {
    if (err instanceof RangeError) return err.message.includes("central") ? "unpacked_too_large" : "file_type_mismatch";
    throw err;
  }
}

/** Whether a file holds these bytes, read in blocks (a match across two blocks counts). */
async function holds(path: string, bytes: Buffer): Promise<boolean> {
  let carry = Buffer.alloc(0);
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) {
    const d = Buffer.concat([carry, chunk as Buffer]);
    if (d.includes(bytes)) return true;
    carry = d.subarray(Math.max(0, d.length - bytes.length));
  }
  return false;
}

/** Plain text, read in blocks: no binary start, no NUL byte (UTF-16 with its byte-order mark aside). */
async function isTextFile(path: string): Promise<boolean> {
  let first = true;
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) {
    const d = chunk as Buffer;
    if (first) {
      first = false;
      if (d.length >= 2 && ((d[0] === 0xff && d[1] === 0xfe) || (d[0] === 0xfe && d[1] === 0xff))) return true;
      if (BINARY_STARTS.some((s) => d.subarray(0, s.length).equals(s))) return false;
    }
    if (d.includes(0)) return false;
  }
  return true;
}
