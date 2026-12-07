/**
 * Pins how media/provenance.ts tells file kinds apart and writes the IPTC label into the XMP of JPEG and PNG, byte
 * for byte, so a restructuring of the module can't change either without a red test.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  contentCredentialsProduct,
  mediaType,
  TRAINED_ALGORITHMIC_MEDIA,
  withXmp,
  xmpPacket,
} from "../src/media/provenance.js";
import {
  BARE_XMP,
  exif,
  FOREIGN_XMP,
  head,
  jfif,
  jpeg,
  jpegXmp,
  png,
  pngChunk,
  pngChunksValid,
  pngXmp,
  sha,
  wav,
  webp,
} from "./provenance-pin-files.js";

// Other files of a worker may set the operator's product name: the label names it, so it is fixed here.
let product: string;
beforeAll(() => {
  product = contentCredentialsProduct();
  contentCredentialsProduct("Academy");
});
afterAll(() => {
  contentCredentialsProduct(product);
});

describe("what kind a file is, by its first bytes", () => {
  it("names each signature, in the order the checks run", () => {
    const cases: [string, Buffer, string | null][] = [
      ["JPEG", head([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"],
      ["PNG", png(), "image/png"],
      ["WebP", webp(), "image/webp"],
      ["MP4", head([0, 0, 0, 0x18], "ftypisom"), "video/mp4"],
      ["M4A", head([0, 0, 0, 0x18], "ftypM4A "), "audio/mp4"],
      ["M4B", head([0, 0, 0, 0x18], "ftypM4B "), "audio/mp4"],
      ["M4V", head([0, 0, 0, 0x18], "ftypM4V "), "video/mp4"],
      ["m4a in small letters", head([0, 0, 0, 0x18], "ftypm4a "), "video/mp4"],
      ["PDF", head("%PDF-1.7"), "application/pdf"],
      ["PDF too short", Buffer.from("%PDF", "latin1"), null],
      ["ID3", head("ID3", [4, 0, 0]), "audio/mpeg"],
      ["MPEG frame FFFB", head([0xff, 0xfb, 0x90]), "audio/mpeg"],
      ["MPEG frame FFE0", head([0xff, 0xe0]), "audio/mpeg"],
      ["ADTS FFF1", head([0xff, 0xf1]), "audio/mpeg"],
      ["FFDF", head([0xff, 0xdf]), null],
      ["WAV", wav(), "audio/wav"],
      ["AVI", head("RIFF", [0, 0, 0, 0], "AVI "), null],
      ["ID3 with ftyp: ftyp first", head("ID3", [0], "ftypM4A "), "audio/mp4"],
      ["RIFF ftyp WEBP: WebP first", head("RIFF", "ftyp", "WEBP"), "image/webp"],
      ["RIFF ftyp WAVE: ftyp first", head("RIFF", "ftyp", "WAVE"), "video/mp4"],
      ["%PDF with ftyp: ftyp first", Buffer.from("%PDFftypisom", "latin1"), "video/mp4"],
      ["empty", Buffer.alloc(0), null],
      ["one byte FF", Buffer.from([0xff]), null],
      ["two bytes FFD8", Buffer.from([0xff, 0xd8]), "image/jpeg"],
      ["text", head("hello world"), null],
    ];
    expect(cases.map(([name, data]) => [name, mediaType(data)])).toEqual(cases.map(([name, , type]) => [name, type]));
  });
});

const OPEN =
  `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">` +
  `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`;
const CLOSE = `</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
/** The description the label is, with the creator tool and the title where the packet has none of its own. */
const label = (tool: string | null, title: string | null) =>
  `<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ` +
  `xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" ` +
  `Iptc4xmpExt:DigitalSourceType="${TRAINED_ALGORITHMIC_MEDIA}"${tool ? ` xmp:CreatorTool="${tool}"` : ""}>` +
  `${title ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>` : ""}` +
  `</rdf:Description>`;
const cover = { generator: "FLUX.2 [pro]", kind: "cover" } as const;

describe("the XMP packet", () => {
  it("is written whole where the file has none, or none with an RDF in it", () => {
    const fresh = OPEN + label("Academy (FLUX.2 [pro])", "Course cover") + CLOSE;
    expect(xmpPacket(cover)).toBe(fresh);
    expect(xmpPacket(cover, "")).toBe(fresh);
    expect(xmpPacket(cover, "<x:xmpmeta>no rdf</x:xmpmeta>")).toBe(fresh);
    // The generator's name goes in as generatorName leaves it.
    expect(xmpPacket({ generator: "OpenAI <GPT> Image & co", kind: "slide" })).toBe(
      OPEN + label("Academy (OpenAI GPT Image co)", "Slide picture") + CLOSE,
    );
  });

  it("keeps another tool's packet, its creator tool and title, and takes out its digital source types", () => {
    expect(xmpPacket(cover, FOREIGN_XMP)).toBe(
      FOREIGN_XMP.replace(
        " Iptc4xmpExt:DigitalSourceType='http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture'",
        "",
      )
        .replace(
          "<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/composite</Iptc4xmpExt:DigitalSourceType>",
          "",
        )
        .replace("</rdf:RDF>", `${label(null, null)}</rdf:RDF>`),
    );
    expect(xmpPacket(cover, BARE_XMP)).toBe(
      BARE_XMP.replace("</rdf:RDF>", `${label("Academy (FLUX.2 [pro])", "Course cover")}</rdf:RDF>`),
    );
  });

  it("replaces a label it wrote earlier instead of adding a second", () => {
    expect(xmpPacket({ generator: "HeyGen", kind: "avatarVideo" }, xmpPacket(cover))).toBe(
      OPEN + label("Academy (HeyGen)", "AI avatar video") + CLOSE,
    );
    expect(xmpPacket(cover, xmpPacket(cover, BARE_XMP))).toBe(xmpPacket(cover, BARE_XMP));
  });
});

describe("the label in a file", () => {
  const big = BARE_XMP.replace("</rdf:RDF>", `<!-- ${"x".repeat(65100)} --></rdf:RDF>`);
  const plain = png();
  const cases: [string, Buffer, { len: number; sha: string } | null][] = [
    ["JPEG with JFIF", jpeg(), { len: 766, sha: "841e36f84d75bcff52650a8fe7eaa474eb95586cb8d0297aed9cd40bea289720" }],
    [
      "JPEG without APP0",
      jpeg([]),
      { len: 748, sha: "e0e069b8b9054f9ee6d82cf3634a673d3134ddaac3aec8452a03625a032145e9" },
    ],
    [
      "JPEG with Exif before JFIF",
      jpeg([exif(), jfif()]),
      { len: 780, sha: "2b7edcf60b3b222e156058207c645d8ca480abf9fcdff523e429d521c6f7a51a" },
    ],
    [
      "JPEG with JFIF, Exif and XMP",
      jpeg([jfif(), exif(), jpegXmp(FOREIGN_XMP)]),
      { len: 957, sha: "209570a8d242050aad6b60650817e120cb6d45c531adef6fcbe79ccc259ac23f" },
    ],
    [
      "JPEG with two XMP segments: the first one counts",
      jpeg([jfif(), jpegXmp(BARE_XMP), jpegXmp(FOREIGN_XMP)]),
      { len: 789, sha: "97021f33f1f7edb45ca742c7c40698300dc5c7ac64c9f70e60ad965e4580bf28" },
    ],
    // With the label added the packet no longer fits one segment: the label alone, as in a plain JPEG.
    [
      "JPEG with an XMP that would outgrow its segment",
      jpeg([jfif(), jpegXmp(big)]),
      { len: 766, sha: "841e36f84d75bcff52650a8fe7eaa474eb95586cb8d0297aed9cd40bea289720" },
    ],
    ["JPEG cut short", jpeg().subarray(0, 12), null],
    [
      "JPEG without a marker after its segments",
      Buffer.concat([Buffer.from([0xff, 0xd8]), jfif(), Buffer.from([0, 0x11, 0x22, 0x33])]),
      null,
    ],
    ["JPEG SOI only", Buffer.from([0xff, 0xd8]), null],
    ["PNG", plain, { len: 733, sha: "ef6b3c39163097d99efc1df39dd310eb1f862fd6645f918c26d0a8f09aee2668" }],
    [
      "PNG with tEXt and XMP",
      png([pngChunk("tEXt", Buffer.from("Comment\0hi", "latin1")), pngXmp(FOREIGN_XMP)]),
      { len: 932, sha: "086b9195a646df2e15358e1975a7629e32c19b058cc8c9d0fc327279ed063d21" },
    ],
    // A compressed packet isn't read: the label is written alone, in place of it.
    [
      "PNG with a compressed XMP",
      png([pngXmp(BARE_XMP, true)]),
      { len: 733, sha: "ef6b3c39163097d99efc1df39dd310eb1f862fd6645f918c26d0a8f09aee2668" },
    ],
    [
      "PNG with two XMP chunks: the first one counts",
      png([pngXmp(BARE_XMP), pngXmp(FOREIGN_XMP)]),
      { len: 756, sha: "ef5d255f835272694f949147eb21cfa7dceac19274093b21bd5b5920edb8b9eb" },
    ],
    ["PNG without IHDR first", Buffer.concat([plain.subarray(0, 8), plain.subarray(33)]), null],
    [
      "PNG cut short after IHDR",
      plain.subarray(0, 40),
      { len: 693, sha: "9b43ac26ff1503f02d190113c7b019f32060b77f65117b315f0e34dfd92da4a0" },
    ],
    // Bytes after IEND are left out.
    [
      "PNG with bytes after IEND",
      Buffer.concat([plain, Buffer.from("trailing bytes")]),
      { len: 733, sha: "ef6b3c39163097d99efc1df39dd310eb1f862fd6645f918c26d0a8f09aee2668" },
    ],
    ["WebP", webp(), null],
    ["WAV", wav(), null],
    ["MP3", head("ID3", [4, 0, 0]), null],
  ];

  it("goes in byte for byte as it does today, and nowhere it can't", () => {
    const got = cases.map(([name, data]) => {
      const out = withXmp(data, cover);
      return [name, out ? { len: out.length, sha: sha(out) } : null];
    });
    expect(got).toEqual(cases.map(([name, , want]) => [name, want]));
  });

  it("leaves every PNG chunk with a right CRC and the label readable", () => {
    const labelled = cases.filter(([, , want]) => want).map(([name, data]) => [name, withXmp(data, cover)!] as const);
    const label = `Iptc4xmpExt:DigitalSourceType="${TRAINED_ALGORITHMIC_MEDIA}"`;
    expect(labelled.filter(([, out]) => !out.toString("utf8").includes(label)).map(([name]) => name)).toEqual([]);
    const pngs = labelled.filter(([name]) => name.startsWith("PNG"));
    expect(pngs).toHaveLength(6);
    expect(pngs.filter(([, out]) => !pngChunksValid(out)).map(([name]) => name)).toEqual([]);
  });
});
