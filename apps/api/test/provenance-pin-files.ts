/**
 * Small media files built byte for byte for the provenance pins: pictures with and without XMP, the first bytes of
 * each kind the portal tells apart, and broken ones. Built here, so a pin never depends on a file elsewhere.
 */
import { createHash } from "node:crypto";

/** The SHA-256 of bytes, as hex: how a pin names a file it expects byte for byte. */
export const sha = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");

const crc = (b: Buffer): number => {
  let c = -1;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ -1) >>> 0;
};

/** One PNG chunk with its length and CRC. */
export const pngChunk = (type: string, data: Buffer): Buffer => {
  const t = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const l = Buffer.alloc(4);
  l.writeUInt32BE(data.length);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(t));
  return Buffer.concat([l, t, c]);
};

/** Whether every chunk of a PNG carries the right CRC. */
export const pngChunksValid = (data: Buffer): boolean => {
  let at = 8;
  while (at + 12 <= data.length) {
    const length = data.readUInt32BE(at);
    if (data.readUInt32BE(at + 8 + length) !== crc(data.subarray(at + 4, at + 8 + length))) return false;
    at += 12 + length;
  }
  return at === data.length;
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A 4×4 PNG of one colour, with further chunks (`extra`) between IHDR and IDAT. */
export function png(extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    ...extra,
    // Four rows of four pixels (30, 58, 138), deflated: fixed bytes, so no zlib version changes a pin.
    pngChunk("IDAT", Buffer.from("78da6390b3ea822306e2380068c30e21", "hex")),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** An iTXt chunk "XML:com.adobe.xmp" holding `xmp`, uncompressed (flag 0) or marked compressed (flag 1). */
export const pngXmp = (xmp: string, compressed = false): Buffer =>
  pngChunk(
    "iTXt",
    Buffer.concat([
      Buffer.from("XML:com.adobe.xmp\0", "latin1"),
      Buffer.from([compressed ? 1 : 0, 0, 0, 0]),
      Buffer.from(xmp, "utf8"),
    ]),
  );

/** A JPEG segment: marker and body, with the length field. */
export const jpegSegment = (marker: number, body: Buffer): Buffer =>
  Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);

/** The XMP namespace an APP1 segment starts with. */
const XMP_NS = Buffer.from("http://ns.adobe.com/xap/1.0/\0", "latin1");

/** An APP1 segment with an XMP packet. */
export const jpegXmp = (xmp: string): Buffer => jpegSegment(0xe1, Buffer.concat([XMP_NS, Buffer.from(xmp, "utf8")]));

/** A small JPEG: SOI, `segments`, a quantisation table, the start of scan, a few scan bytes and EOI. */
export function jpeg(segments: Buffer[] = [jfif()]): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...segments,
    jpegSegment(0xdb, Buffer.alloc(67, 1)),
    jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([0x12, 0x34, 0x56, 0x78]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** An APP0 JFIF segment. */
export const jfif = (): Buffer => jpegSegment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1"));

/** An APP1 Exif segment (its body is no real Exif: only the marker and name count here). */
export const exif = (): Buffer => jpegSegment(0xe1, Buffer.from("Exif\0\0MM\0*", "latin1"));

/** A tenth of a second of silence as WAV. */
export function wav(): Buffer {
  const pcm = Buffer.alloc(3200);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** The first bytes of a file, from latin1 text and bytes, padded to 64 bytes. */
export const head = (...parts: (string | number[])[]): Buffer =>
  Buffer.concat([
    ...parts.map((p) => (typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.from(p))),
    Buffer.alloc(64),
  ]).subarray(0, 64);

/** A WebP header. */
export const webp = (): Buffer => head("RIFF", [0x24, 0, 0, 0], "WEBPVP8 ");

/** An XMP packet as another tool writes it: its own creator tool, title and a digital source type. */
export const FOREIGN_XMP =
  `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">` +
  `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"` +
  ` xmp:CreatorTool="Paint 9" Iptc4xmpExt:DigitalSourceType='http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture'>` +
  `<dc:title xmlns:dc="http://purl.org/dc/elements/1.1/"><rdf:Alt><rdf:li xml:lang="x-default">Holiday</rdf:li></rdf:Alt></dc:title>` +
  `<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/composite</Iptc4xmpExt:DigitalSourceType>` +
  `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

/** An XMP packet with no creator tool and no title, only a description of its own. */
export const BARE_XMP =
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" xmlns:tiff="http://ns.adobe.com/tiff/1.0/" tiff:Orientation="1"/>` +
  `</rdf:RDF></x:xmpmeta>`;
