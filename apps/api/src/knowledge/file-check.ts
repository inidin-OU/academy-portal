import { constants, inflateRawSync, inflateSync } from "node:zlib";
import type { Sql, Tx } from "../db/client.js";
import { pdfSecurity } from "./pdf-security.js";
import { AUDIO_TYPES, VIDEO_TYPES, isAudio, isVideo } from "./recordings.js";

/**
 * What a file a connector sends must be before the document reader sees it (ADR 0393). Its name
 * says what it claims to be; its bytes must say the same, and a container or a picture must not
 * unpack into more than the platform allows (zip bombs, decompression bombs). Nothing here runs
 * the file: it is read as bytes only.
 */

export type FileRefusal =
  /** The bytes aren't what the file's name says (a renamed program, a PDF called .docx …). */
  | "file_type_mismatch"
  /** An Office file unpacks into more, or more parts, than the platform allows. */
  | "unpacked_too_large"
  /** A picture has more pixels than the platform allows. */
  | "image_too_large"
  /** It carries something that runs or launches: macros, ActiveX, embedded programs, PDF scripts (ADR 0394). */
  | "active_content"
  /**
   * It is encrypted (ADR 0511): a PDF with an /Encrypt dictionary, an Office file saved with a
   * password. Its content can't be checked, and may need a password to read.
   */
  | "encrypted"
  /**
   * A PDF that opens without a password but restricts copying (ADR 0534): checked for active content
   * like any other, and read once the organisation confirmed its rights to use the content.
   */
  | "copy_protected";

export interface FileLimits {
  /** Largest file taken at all, in MB (never above the server's KNOWLEDGE_MAX_FILE_MB). */
  maxFileMb: number;
  /** What an Office file (a zip) may unpack to, in MB. */
  maxUnpackedMb: number;
  /** How many parts an Office file may have. */
  maxEntries: number;
  /** How many pixels a picture may have, in millions. */
  maxImageMegapixels: number;
  /** How many pictures of one document the organisation's model describes (ADR 0398); 0: none. */
  maxPictures: number;
  /** How long a recording may run, in minutes (ADR 0399). */
  maxMediaMinutes: number;
  /** How many files one upload in the browser may take at once (ADR 0400). */
  maxBatchFiles: number;
  /** How much one upload in the browser may take at once, in MB (ADR 0400). */
  maxBatchMb: number;
  /** Rows of one sheet above which its rows are found by full text only, without vectors (ADR 0473). */
  vectorRowsPerSheet: number;
  /** Rows of one sheet the platform keeps at most; the rest is counted and shown (ADR 0473). */
  maxRowsPerSheet: number;
  /** What a spreadsheet (XLSX, ODS) may unpack to, in MB: big tables unpack far beyond documents (ADR 0473). */
  maxUnpackedTableMb: number;
  /** Pages of a PDF read at most; the rest is counted and shown (ADR 0474). */
  maxPdfPages: number;
  /** From this size (MB) Office files and PDFs go to the reader for large files (ADR 0474). */
  largeFileMb: number;
  /** The largest text or CSV file, Office file (spreadsheets too) and PDF, in MB (ADR 0475). */
  maxTextMb: number;
  maxOfficeMb: number;
  maxPdfMb: number;
  /** Files past the scanner's own limit are scanned in blocks of this many MB (ADR 0475). */
  scanBlockMb: number;
}

export const DEFAULT_FILE_LIMITS: FileLimits = {
  maxFileMb: 50,
  maxUnpackedMb: 500,
  maxEntries: 10_000,
  maxImageMegapixels: 40,
  maxPictures: 20,
  maxMediaMinutes: 120,
  maxBatchFiles: 200,
  maxBatchMb: 1000,
  vectorRowsPerSheet: 20_000,
  maxRowsPerSheet: 5_000_000,
  maxUnpackedTableMb: 8192,
  maxPdfPages: 5000,
  largeFileMb: 100,
  maxTextMb: 10_240,
  maxOfficeMb: 2048,
  maxPdfMb: 2048,
  scanBlockMb: 64,
};

/** The platform's setting (`platform_settings.knowledgeFiles`, edited in the admin console). */
export const FILE_LIMITS_KEY = "knowledgeFiles";

const CACHE_MS = 30_000;
let cached: { at: number; value: FileLimits } | null = null;

/** Drops the cached setting (tests). */
export const forgetFileLimits = () => {
  cached = null;
};

/**
 * The platform's file limits, read live (cached for half a minute). Values that are missing or out
 * of range fall back to the defaults; the file size never goes above the server's ceiling.
 */
export async function fileLimits(sql: Sql | Tx, ceilingBytes: number): Promise<FileLimits & { ceilingMb: number }> {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const [row] = await sql<{ value: unknown }[]>`select value from platform_settings where key = ${FILE_LIMITS_KEY}`;
    cached = { at: Date.now(), value: parseLimits(row?.value) };
  }
  const ceilingMb = Math.floor(ceilingBytes / 1048576);
  return { ...cached.value, maxFileMb: Math.min(cached.value.maxFileMb, ceilingMb), ceilingMb };
}

export function parseLimits(raw: unknown): FileLimits {
  const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const int = (key: keyof FileLimits, min: number, max: number) => {
    const n = v[key];
    return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : DEFAULT_FILE_LIMITS[key];
  };
  return {
    maxFileMb: int("maxFileMb", 1, 500),
    maxUnpackedMb: int("maxUnpackedMb", 1, 5000),
    maxEntries: int("maxEntries", 10, 100_000),
    maxImageMegapixels: int("maxImageMegapixels", 1, 500),
    maxPictures: int("maxPictures", 0, 200),
    maxMediaMinutes: int("maxMediaMinutes", 1, 600),
    maxBatchFiles: int("maxBatchFiles", 1, 5000),
    maxBatchMb: int("maxBatchMb", 1, 50_000),
    vectorRowsPerSheet: int("vectorRowsPerSheet", 0, 100_000_000),
    maxRowsPerSheet: int("maxRowsPerSheet", 1000, 100_000_000),
    maxUnpackedTableMb: int("maxUnpackedTableMb", 1, 100_000),
    maxPdfPages: int("maxPdfPages", 1, 100_000),
    largeFileMb: int("largeFileMb", 1, 10_240),
    maxTextMb: int("maxTextMb", 1, 102_400),
    maxOfficeMb: int("maxOfficeMb", 1, 10_240),
    maxPdfMb: int("maxPdfMb", 1, 10_240),
    scanBlockMb: int("scanBlockMb", 1, 1024),
  };
}

export const TEXT = new Set(["md", "markdown", "txt", "csv", "tsv", "adoc", "asciidoc", "html", "htm"]);
/** Zips by their main folder; "ods" stands for OpenDocument's own layout (mimetype, content.xml). */
export const OFFICE: Record<string, string> = { docx: "word/", pptx: "ppt/", xlsx: "xl/", xlsm: "xl/", ods: "ods" };
/**
 * The largest file of a type (ADR 0475): text and CSV, Office files (spreadsheets too) and PDFs
 * each by their own limit, everything else (pictures, recordings) by `maxFileMb`; never above the
 * server's ceiling (KNOWLEDGE_MAX_FILE_MB), which `fileLimits` was given.
 */
export function maxBytesFor(ext: string, limits: FileLimits & { ceilingMb?: number }): number {
  const mb = TEXT.has(ext)
    ? limits.maxTextMb
    : ext in OFFICE
      ? limits.maxOfficeMb
      : ext === "pdf"
        ? limits.maxPdfMb
        : limits.maxFileMb;
  return Math.min(mb, limits.ceilingMb ?? mb) * 1048576;
}

/** Spreadsheets unpack within their own limit (ADR 0473). */
export const SPREADSHEETS = new Set(["xlsx", "xlsm", "ods"]);
/** The limits a zip of this type is checked against. */
export const zipLimits = (ext: string, limits: FileLimits): FileLimits =>
  SPREADSHEETS.has(ext) ? { ...limits, maxUnpackedMb: limits.maxUnpackedTableMb } : limits;
const IMAGES = new Set(["png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"]);

/** Checks a file's bytes against the extension of its name; null when it may be read. */
export function checkFile(data: Buffer, ext: string, limits: FileLimits): FileRefusal | null {
  if (ext === "pdf") {
    if (!isPdf(data)) return "file_type_mismatch";
    const text = data.toString("latin1");
    if (!pdfEncrypted(text)) return pdfActive(data, limits);
    // Encrypted (ADR 0511, 0534): another security handler refuses it. The standard one may only restrict
    // copying: its encrypted streams can't be checked (nothing is decrypted here), what is readable is,
    // and it is "copy_protected" until the organisation confirms its rights; the reader then opens it,
    // or refuses it when it needs a password.
    if (pdfSecurity(text)?.kind !== "standard") return "encrypted";
    return pdfActive(data, limits, { encrypted: true }) ?? "copy_protected";
  }
  if (TEXT.has(ext)) return isText(data) ? null : "file_type_mismatch";
  if (ext in OFFICE) return checkOffice(data, OFFICE[ext]!, zipLimits(ext, limits));
  if (AUDIO_TYPES.includes(ext)) return isAudio(data, ext) ? null : "file_type_mismatch";
  if (VIDEO_TYPES.includes(ext)) return isVideo(data, ext) ? null : "file_type_mismatch";
  if (IMAGES.has(ext)) {
    const size = imageSize(data, ext);
    if (!size) return "file_type_mismatch";
    return size.width * size.height > limits.maxImageMegapixels * 1_000_000 ? "image_too_large" : null;
  }
  // Anything else isn't read at all (the caller refuses it as an unsupported type before this).
  return "file_type_mismatch";
}

/**
 * An encrypted PDF (ADR 0511): its trailer (or cross-reference stream) names an /Encrypt dictionary,
 * by reference or inline. Its strings and streams are encrypted, so neither the check for active
 * content nor a reader can rely on them.
 */
export const pdfEncrypted = (text: string) => /\/Encrypt\s*(\d+\s+\d+\s+R\b|<<)/.test(text);

/** An OLE compound file (old Office, and the wrapper of an Office file saved with a password). */
export const isOle = (d: Buffer) =>
  d.length >= 8 && d.readUInt32BE(0) === 0xd0cf11e0 && d.readUInt32BE(4) === 0xa1b11ae1;

/** The stream an encrypted Office file keeps its package in (MS-OFFCRYPTO), as its directory names it. */
export const ENCRYPTED_PACKAGE = Buffer.from("EncryptedPackage", "utf16le");

/** A PDF's header lies within its first 1,024 bytes (the readers allow some junk before it). */
const isPdf = (d: Buffer) => d.subarray(0, 1024).includes("%PDF-");

/** Known binary starts: a text file never begins like this (programs and archives also hold NUL bytes). */
export const BINARY_STARTS = [
  Buffer.from("%PDF-"),
  Buffer.from([0x50, 0x4b, 0x03, 0x04]), // zip
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF program
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), // Mach-O
  Buffer.from([0x89, 0x50, 0x4e, 0x47]), // PNG
  Buffer.from([0xff, 0xd8, 0xff]), // JPEG
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), // old Office (OLE)
];

/** Plain text: no NUL byte (UTF-16 with its byte-order mark aside) and no binary start. */
function isText(d: Buffer): boolean {
  if (d.length >= 2 && ((d[0] === 0xff && d[1] === 0xfe) || (d[0] === 0xfe && d[1] === 0xff))) return true;
  if (BINARY_STARTS.some((s) => d.subarray(0, s.length).equals(s))) return false;
  return !d.includes(0);
}

/**
 * An Office file is a zip with `[Content_Types].xml` and its own folder (word/, ppt/, xl/). Its
 * central directory says how many parts it has and what they unpack to; that is checked against
 * the limits without unpacking anything. Zip64 (sizes past 4 GB) is never an Office document's.
 */
function checkOffice(d: Buffer, folder: string, limits: FileLimits): FileRefusal | null {
  if (isOle(d)) return d.includes(ENCRYPTED_PACKAGE) ? "encrypted" : "file_type_mismatch";
  return checkZip((at, length) => d.subarray(at, at + length), d.length, folder, limits);
}

/**
 * The same check for a zip of any size, read in pieces (ADR 0472): its first bytes, its last 64 KB
 * and its central directory, never the whole file.
 */
export function checkZip(
  read: (at: number, length: number) => Buffer,
  size: number,
  folder: string,
  limits: FileLimits,
): FileRefusal | null {
  if (size < 22 || read(0, 4).readUInt32LE(0) !== 0x04034b50) return "file_type_mismatch";
  // The end of the central directory: within the last 64 KB plus its own 22 bytes.
  const tailAt = Math.max(0, size - 65_557);
  const tail = read(tailAt, size - tailAt);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return "file_type_mismatch";
  const entries = tail.readUInt16LE(eocd + 10);
  const dirSize = tail.readUInt32LE(eocd + 12);
  const dirStart = tail.readUInt32LE(eocd + 16);
  if (entries === 0xffff || dirStart === 0xffffffff || dirSize === 0xffffffff) return "unpacked_too_large";
  if (entries > limits.maxEntries) return "unpacked_too_large";
  if (dirStart + dirSize > tailAt + eocd) return "file_type_mismatch";
  const found: { manifest?: ZipPart } = {};
  const refused = centralDirectory(read(dirStart, dirSize), entries, folder, limits, found);
  if (refused) return refused;
  // An OpenDocument file saved with a password (ADR 0529): its manifest describes how each part is encrypted.
  return folder === "ods" && found.manifest && odfEncrypted(read, found.manifest) ? "encrypted" : null;
}

/** Where a part of a zip lies, as its central directory says. */
interface ZipPart {
  method: number;
  compressed: number;
  size: number;
  /** Its local header. */
  offset: number;
}

/** The manifest is small: past this it isn't read for the check (the reader refuses an encrypted file then). */
const MANIFEST_BYTES = 1048576;

/**
 * An encrypted OpenDocument file (ODF 1.2, part 3, "Encryption"): `META-INF/manifest.xml` gives each
 * encrypted part its `manifest:encryption-data`. Its parts are then no XML a reader can read, and
 * nothing in them can be checked. A manifest that can't be read decides nothing.
 */
function odfEncrypted(read: (at: number, length: number) => Buffer, part: ZipPart): boolean {
  if (part.size > MANIFEST_BYTES || part.compressed > MANIFEST_BYTES || (part.method !== 0 && part.method !== 8))
    return false;
  try {
    const local = read(part.offset, 30);
    if (local.length < 30 || local.readUInt32LE(0) !== 0x04034b50) return false;
    const data = read(part.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28), part.compressed);
    const xml = part.method === 0 ? data : inflateRawSync(data, { maxOutputLength: MANIFEST_BYTES });
    return /<(\w+:)?encryption-data\b/.test(xml.toString("utf8"));
  } catch {
    return false;
  }
}

/** The parts a zip's central directory lists: their names, and what they unpack to. */
function centralDirectory(
  dir: Buffer,
  entries: number,
  folder: string,
  limits: FileLimits,
  found: { manifest?: ZipPart } = {},
): FileRefusal | null {
  let p = 0;
  let unpacked = 0;
  let types = false;
  let main = false;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > dir.length || dir.readUInt32LE(p) !== 0x02014b50) return "file_type_mismatch";
    const compressed = dir.readUInt32LE(p + 20);
    const size = dir.readUInt32LE(p + 24);
    const nameLength = dir.readUInt16LE(p + 28);
    const extraLength = dir.readUInt16LE(p + 30);
    const commentLength = dir.readUInt16LE(p + 32);
    if (compressed === 0xffffffff || size === 0xffffffff) return "unpacked_too_large";
    const name = dir.subarray(p + 46, p + 46 + nameLength).toString("utf8");
    // Macros, ActiveX controls and embedded objects (programs, other documents) run or launch.
    if (ACTIVE_PART.test(name) || (folder === "ods" && ACTIVE_ODS.test(name))) return "active_content";
    if (folder === "ods" ? name === "mimetype" : name === "[Content_Types].xml") types = true;
    if (folder === "ods" ? name === "content.xml" : name.startsWith(folder)) main = true;
    if (name === "META-INF/manifest.xml")
      found.manifest = { method: dir.readUInt16LE(p + 10), compressed, size, offset: dir.readUInt32LE(p + 42) };
    unpacked += size;
    if (unpacked > limits.maxUnpackedMb * 1048576) return "unpacked_too_large";
    // One part unpacking a thousandfold and beyond a megabyte is a bomb, not a document.
    if (size > 1048576 && size > Math.max(compressed, 1) * 1000) return "unpacked_too_large";
    p += 46 + nameLength + extraLength + commentLength;
  }
  return types && main ? null : "file_type_mismatch";
}

/**
 * Office parts that run or launch: VBA macros, ActiveX controls, and embedded programs or macro
 * documents. Embedded OLE objects (an old chart, a Visio drawing) stay: the malware scanner reads
 * them, and Docling never opens them.
 */
/** OpenDocument macros and scripts. */
const ACTIVE_ODS = /^(Basic|Scripts)\//i;

const ACTIVE_PART =
  /(^|\/)vbaProject\.bin$|(^|\/)vbaData\.xml$|^(word|ppt|xl)\/activeX\/|^(word|ppt|xl)\/embeddings\/.*\.(exe|dll|scr|com|bat|cmd|js|vbs|ps1|jar|msi|docm|xlsm|pptm)$/i;

/**
 * PDF names that run or launch something: scripts, launch actions, embedded files, rich media and
 * XFA forms (which carry scripts). Docling never runs them, but a file that has them is no plain
 * document, and whoever opens the original later might.
 */
export const PDF_ACTIVE = new Set([
  "/JavaScript",
  "/JS",
  "/Launch",
  "/EmbeddedFile",
  "/EmbeddedFiles",
  "/RichMedia",
  "/XFA",
]);

/** Names in PDF syntax, with #xx escapes decoded (/J#61vaScript is /JavaScript). */
export function pdfNames(text: string): string[] {
  return (text.match(/\/(?:[A-Za-z0-9_.+-]|#[0-9A-Fa-f]{2})+/g) ?? []).map((n) =>
    n.replace(/#([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))),
  );
}

/** Filters that only ever hold picture data: no PDF reader looks for objects in them. */
const PICTURE_FILTERS = new Set(["/DCTDecode", "/DCT", "/JPXDecode", "/CCITTFaxDecode", "/CCF", "/JBIG2Decode"]);

/** A stream's filters, from its dictionary: `/Filter /Name` or `/Filter [ /A /B ]`, in the order they apply. */
function streamFilters(dict: string): string[] {
  const m = /\/Filter\s*(\[[^\]]*\]|\/(?:[A-Za-z0-9_.+-]|#[0-9A-Fa-f]{2})+)/.exec(dict);
  return m ? pdfNames(m[1]!) : [];
}

function asciiHex(d: Buffer): Buffer {
  const text = d.toString("latin1");
  const end = text.indexOf(">");
  const hex = (end < 0 ? text : text.slice(0, end)).replace(/\s+/g, "");
  if (!/^[0-9A-Fa-f]*$/.test(hex)) throw new Error("not hex");
  return Buffer.from(hex.length % 2 ? hex + "0" : hex, "hex");
}

function ascii85(d: Buffer): Buffer {
  let text = d.toString("latin1").replace(/\s+/g, "");
  if (text.startsWith("<~")) text = text.slice(2);
  const end = text.indexOf("~>");
  if (end >= 0) text = text.slice(0, end);
  const out: number[] = [];
  let group: number[] = [];
  for (const ch of text) {
    if (ch === "z" && group.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    const c = ch.charCodeAt(0) - 33;
    if (c < 0 || c > 84) throw new Error("not ascii85");
    group.push(c);
    if (group.length === 5) {
      const n = group.reduce((a, x) => a * 85 + x, 0);
      out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
      group = [];
    }
  }
  if (group.length > 1) {
    const k = group.length;
    while (group.length < 5) group.push(84);
    const n = group.reduce((a, x) => a * 85 + x, 0);
    out.push(...[(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].slice(0, k - 1));
  }
  return Buffer.from(out);
}

function runLength(d: Buffer): Buffer {
  const out: Buffer[] = [];
  for (let i = 0; i < d.length;) {
    const n = d[i]!;
    if (n === 128) break;
    if (n < 128) {
      out.push(d.subarray(i + 1, i + 2 + n));
      i += 2 + n;
    } else {
      out.push(Buffer.alloc(257 - n, d[i + 1] ?? 0));
      i += 2;
    }
  }
  return Buffer.concat(out);
}

/**
 * A stream's content with its filters undone, within `room` bytes: "picture" for picture data,
 * "too_large" past the room, "undecodable" for a filter not read here or bytes it can't take.
 */
function decodeStream(data: Buffer, filters: string[], room: number): Buffer | "picture" | "too_large" | "undecodable" {
  let out = data;
  for (const f of filters) {
    if (PICTURE_FILTERS.has(f)) return "picture";
    try {
      if (f === "/FlateDecode" || f === "/Fl")
        out = inflateSync(out, { maxOutputLength: room, finishFlush: constants.Z_SYNC_FLUSH });
      else if (f === "/ASCIIHexDecode" || f === "/AHx") out = asciiHex(out);
      else if (f === "/ASCII85Decode" || f === "/A85") out = ascii85(out);
      else if (f === "/RunLengthDecode" || f === "/RL") out = runLength(out);
      else return "undecodable";
    } catch (err) {
      return (err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "too_large" : "undecodable";
    }
    if (out.length > room) return "too_large";
  }
  return out;
}

/**
 * Whether a PDF carries active content, in its plain objects or inside streams. Object streams
 * (`/Type /ObjStm`) hold dictionaries a reader acts on, so they must be read completely: one that
 * is too large, has a filter not read here (LZW, a predictor) or can't be undone refuses the file.
 * Other streams (pages, pictures, fonts) are read as far as
 * they go: names in them are drawing or data, nothing a reader runs.
 * Of an encrypted PDF (copy-protected, ADR 0534) only what is readable is checked: its plain objects,
 * and streams a writer left unencrypted. Encrypted object streams can't be read here and refuse
 * nothing; that they couldn't be checked is what the organisation confirms.
 */
function pdfActive(d: Buffer, limits: FileLimits, opts: { encrypted?: boolean } = {}): FileRefusal | null {
  if (pdfNames(d.toString("latin1")).some((n) => PDF_ACTIVE.has(n))) return "active_content";
  const budget = { left: limits.maxUnpackedMb * 1048576 };
  let at = 0;
  for (;;) {
    const start = d.indexOf("stream", at, "latin1");
    if (start < 0) break;
    let body = start + 6;
    if (d[body] === 0x0d) body++;
    if (d[body] === 0x0a) body++;
    const end = d.indexOf("endstream", body, "latin1");
    if (end < 0) break;
    at = end + 9;
    // "endstream" itself contains "stream": skip it.
    if (d.subarray(start - 3, start).toString("latin1") === "end") continue;
    const objAt = d.lastIndexOf("obj", start, "latin1");
    const dict = d.subarray(Math.max(objAt < 0 ? 0 : objAt, start - 65536), start).toString("latin1");
    const objectStream = /\/Type\s*\/ObjStm\b/.test(dict);
    if (objectStream && /\/Predictor\s+([2-9]|1\d)/.test(dict)) return "active_content";
    const seen = streamNames([d.subarray(body, end)], streamFilters(dict), budget);
    if (seen === "active") return "active_content";
    // An object stream past what may be unpacked, or that can't be undone, holds dictionaries no one can check.
    if (objectStream && seen === "too_large") return "unpacked_too_large";
    if (objectStream && seen === "unreadable" && !opts.encrypted) return "active_content";
  }
  return null;
}

/**
 * A stream's data, decrypted and as it stands, decoded within what may still be unpacked: whether a
 * name in it runs or launches, or it couldn't be read (too large, or undecodable either way).
 */
function streamNames(
  candidates: Buffer[],
  filters: string[],
  budget: { left: number },
): "active" | "clean" | "too_large" | "unreadable" {
  let readable = false;
  for (const data of candidates) {
    const decoded = budget.left > 0 ? decodeStream(data, filters, Math.min(budget.left, 64 * 1048576)) : "too_large";
    if (decoded === "too_large") return readable ? "clean" : "too_large";
    if (!Buffer.isBuffer(decoded)) continue;
    readable = true;
    budget.left -= decoded.length;
    if (pdfNames(decoded.toString("latin1")).some((n) => PDF_ACTIVE.has(n))) return "active";
  }
  return readable ? "clean" : "unreadable";
}

/** A picture's width and height from its header, or null when its bytes aren't that kind of picture. */
export function imageSize(d: Buffer, ext: string): { width: number; height: number } | null {
  try {
    switch (ext) {
      case "png":
        if (d.length < 24 || d.readUInt32BE(0) !== 0x89504e47 || d.subarray(12, 16).toString("latin1") !== "IHDR")
          return null;
        return { width: d.readUInt32BE(16), height: d.readUInt32BE(20) };
      case "jpg":
      case "jpeg":
        return jpegSize(d);
      case "bmp":
        if (d.length < 26 || d.subarray(0, 2).toString("latin1") !== "BM") return null;
        return { width: Math.abs(d.readInt32LE(18)), height: Math.abs(d.readInt32LE(22)) };
      case "webp":
        return webpSize(d);
      case "tif":
      case "tiff":
        return tiffSize(d);
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** JPEG: the size stands in the first start-of-frame segment. */
function jpegSize(d: Buffer): { width: number; height: number } | null {
  if (d.length < 4 || d[0] !== 0xff || d[1] !== 0xd8) return null;
  let p = 2;
  while (p + 9 < d.length) {
    if (d[p] !== 0xff) return null;
    const marker = d[p + 1]!;
    if (marker === 0xff) {
      p++;
      continue;
    }
    const length = d.readUInt16BE(p + 2);
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: d.readUInt16BE(p + 5), width: d.readUInt16BE(p + 7) };
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    p += 2 + length;
  }
  return null;
}

/** WebP: RIFF…WEBP with a lossy (VP8), lossless (VP8L) or extended (VP8X) first chunk. */
function webpSize(d: Buffer): { width: number; height: number } | null {
  if (
    d.length < 30 ||
    d.subarray(0, 4).toString("latin1") !== "RIFF" ||
    d.subarray(8, 12).toString("latin1") !== "WEBP"
  )
    return null;
  const chunk = d.subarray(12, 16).toString("latin1");
  if (chunk === "VP8 ") return { width: d.readUInt16LE(26) & 0x3fff, height: d.readUInt16LE(28) & 0x3fff };
  if (chunk === "VP8L") {
    const bits = d.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") return { width: d.readUIntLE(24, 3) + 1, height: d.readUIntLE(27, 3) + 1 };
  return null;
}

/** TIFF: width (tag 256) and length (tag 257) in the first image directory. */
function tiffSize(d: Buffer): { width: number; height: number } | null {
  const order = d.subarray(0, 2).toString("latin1");
  if (order !== "II" && order !== "MM") return null;
  const le = order === "II";
  const u16 = (o: number) => (le ? d.readUInt16LE(o) : d.readUInt16BE(o));
  const u32 = (o: number) => (le ? d.readUInt32LE(o) : d.readUInt32BE(o));
  if (u16(2) !== 42) return null;
  const ifd = u32(4);
  const count = u16(ifd);
  let width = 0;
  let height = 0;
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12;
    const tag = u16(e);
    const type = u16(e + 2);
    const value = type === 3 ? u16(e + 8) : u32(e + 8);
    if (tag === 256) width = value;
    if (tag === 257) height = value;
  }
  return width && height ? { width, height } : null;
}
