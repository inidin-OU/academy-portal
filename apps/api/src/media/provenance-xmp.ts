/**
 * The IPTC label in a file's XMP (JPEG, PNG) and what kind a file is by its first bytes: plain byte work, no
 * library and no state beyond the CRC table.
 */
import { contentCredentialsProduct, generatorName } from "./names.js";
import { AI_MEDIA_KINDS, TRAINED_ALGORITHMIC_MEDIA, type AiMediaInfo } from "./provenance-types.js";

const escapeXml = (s: string) =>
  s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

const DESCRIPTION_OPEN = `<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"`;
/** The description this module wrote into a packet earlier, exactly as `description` writes it. */
const OWN_DESCRIPTION = new RegExp(
  `${DESCRIPTION_OPEN.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}[^>]*>(?:<dc:title>.*?</dc:title>)?</rdf:Description>`,
  "gs",
);

function description(info: AiMediaInfo, has: { tool: boolean; title: boolean }): string {
  const tool = has.tool
    ? ""
    : ` xmp:CreatorTool="${escapeXml(`${contentCredentialsProduct()} (${generatorName(info.generator)})`)}"`;
  const title = has.title
    ? ""
    : `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(AI_MEDIA_KINDS[info.kind])}</rdf:li></rdf:Alt></dc:title>`;
  return `${DESCRIPTION_OPEN} Iptc4xmpExt:DigitalSourceType="${TRAINED_ALGORITHMIC_MEDIA}"${tool}>${title}</rdf:Description>`;
}

/**
 * The XMP packet with the IPTC digital source type and the tool that made it. A packet the file
 * already has is kept: the label is added to it (another digital source type in it gives way), and
 * its own creator tool and title stay.
 */
export function xmpPacket(info: AiMediaInfo, existing: string | null = null): string {
  if (existing && existing.includes("</rdf:RDF>")) {
    const kept = existing
      .replace(OWN_DESCRIPTION, "")
      .replace(/\s+Iptc4xmpExt:DigitalSourceType\s*=\s*("[^"]*"|'[^']*')/g, "")
      .replace(/<Iptc4xmpExt:DigitalSourceType\b[^>]*>[^<]*<\/Iptc4xmpExt:DigitalSourceType>/g, "");
    const has = { tool: /xmp:CreatorTool\s*[=>]/.test(kept), title: /<dc:title[\s>]/.test(kept) };
    return kept.replace("</rdf:RDF>", `${description(info, has)}</rdf:RDF>`);
  }
  return (
    `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    description(info, { tool: false, title: false }) +
    `</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  );
}

/** The media type the first bytes of a file show; null for a kind not told apart here. */
export const mediaType = (data: Buffer): string | null =>
  data[0] === 0xff && data[1] === 0xd8
    ? "image/jpeg"
    : data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      ? "image/png"
      : data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP"
        ? "image/webp"
        : // MPEG-4 audio (a cut of a recording without picture, ADR 0385) is told from video by its brand.
          data.subarray(4, 8).toString("latin1") === "ftyp"
          ? /^M4[AB] $/.test(data.subarray(8, 12).toString("latin1"))
            ? "audio/mp4"
            : "video/mp4"
          : data.subarray(0, 5).toString("latin1") === "%PDF-"
            ? "application/pdf"
            : data.subarray(0, 3).toString("latin1") === "ID3" || (data[0] === 0xff && (data[1]! & 0xe0) === 0xe0)
              ? "audio/mpeg"
              : data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WAVE"
                ? "audio/wav"
                : null;

/**
 * Whether the bytes could hold a C2PA manifest. Only a reason to leave a file alone where the
 * library isn't here to read it; never a statement that it carries Content Credentials.
 */
export const mayCarryC2pa = (data: Buffer): boolean =>
  data.includes(Buffer.from("c2pa", "latin1")) && data.includes(Buffer.from("jumb", "latin1"));

const XMP_NS = Buffer.from("http://ns.adobe.com/xap/1.0/\0", "latin1");
type MakeXmp = (existing: string | null) => string;

/** JPEG: the XMP as an APP1 segment right after SOI and any APP0 (JFIF), in place of an earlier XMP segment. */
function jpegWithXmp(data: Buffer, make: MakeXmp): Buffer | null {
  const first: Buffer[] = [],
    later: Buffer[] = [];
  let existing: string | null = null;
  let at = 2;
  // Walk the segments before the image data (SOS); the existing XMP APP1 is taken out. APP0 (JFIF) stays first.
  while (at + 4 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1]!;
    if (marker === 0xda || marker === 0xd9) break;
    const end = at + 2 + data.readUInt16BE(at + 2);
    if (end > data.length) return null;
    const isXmp = marker === 0xe1 && data.subarray(at + 4, at + 4 + XMP_NS.length).equals(XMP_NS);
    if (isXmp) existing ??= data.subarray(at + 4 + XMP_NS.length, end).toString("utf8");
    else (marker === 0xe0 && !later.length ? first : later).push(data.subarray(at, end));
    at = end;
  }
  if (data[at] !== 0xff) return null;
  const segment = (xmp: string): Buffer | null => {
    const body = Buffer.concat([XMP_NS, Buffer.from(xmp, "utf8")]);
    if (body.length + 2 > 0xffff) return null;
    return Buffer.concat([
      Buffer.from([0xff, 0xe1]),
      Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 0xff]),
      body,
    ]);
  };
  // A packet too long for one segment with the label added: the label alone.
  const xmp = segment(make(existing)) ?? segment(make(null));
  if (!xmp) return null;
  return Buffer.concat([data.subarray(0, 2), ...first, xmp, ...later, data.subarray(at)]);
}

let crcTable: Int32Array | null = null;
function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

const PNG_XMP = "XML:com.adobe.xmp\0";

/** PNG: the XMP as an iTXt chunk "XML:com.adobe.xmp" right after IHDR, in place of an earlier one. */
function pngWithXmp(data: Buffer, make: MakeXmp): Buffer | null {
  const chunks: Buffer[] = [];
  let existing: string | null = null;
  let at = 8;
  while (at + 12 <= data.length) {
    const length = data.readUInt32BE(at);
    const type = data.subarray(at + 4, at + 8).toString("latin1");
    const end = at + 12 + length;
    if (end > data.length) return null;
    const isXmp = type === "iTXt" && data.subarray(at + 8, at + 8 + PNG_XMP.length).toString("latin1") === PNG_XMP;
    // Keyword, then compression flag and method, an empty language and an empty translated keyword: the text follows when it isn't compressed.
    if (isXmp)
      existing ??= data.subarray(at + 8 + PNG_XMP.length, at + 8 + PNG_XMP.length + 4).equals(Buffer.alloc(4))
        ? data.subarray(at + 8 + PNG_XMP.length + 4, end - 4).toString("utf8")
        : null;
    else chunks.push(data.subarray(at, end));
    at = end;
    if (type === "IEND") break;
  }
  if (!chunks.length || chunks[0]!.subarray(4, 8).toString("latin1") !== "IHDR") return null;
  const payload = Buffer.concat([Buffer.from(`${PNG_XMP}\0\0\0\0`, "latin1"), Buffer.from(make(existing), "utf8")]);
  const typed = Buffer.concat([Buffer.from("iTXt", "latin1"), payload]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([data.subarray(0, 8), chunks[0]!, length, typed, crc, ...chunks.slice(1)]);
}

/** The file with the IPTC label in its XMP, or null where the format has none here. */
export function withXmp(data: Buffer, info: AiMediaInfo): Buffer | null {
  const type = mediaType(data);
  const make: MakeXmp = (existing) => xmpPacket(info, existing);
  try {
    return type === "image/jpeg" ? jpegWithXmp(data, make) : type === "image/png" ? pngWithXmp(data, make) : null;
  } catch {
    return null;
  }
}
