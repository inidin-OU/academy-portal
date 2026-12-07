import { deflateSync } from "node:zlib";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_FILE_LIMITS, checkFile } from "../src/knowledge/file-check.js";
import { redraw } from "../src/knowledge/pictures.js";
import { ClamdScanner, ScannerUnavailable, verdict } from "../src/security/clamav.js";
import { EICAR, fakeClamd, pdf, zip } from "./file-fixtures.js";

const limits = DEFAULT_FILE_LIMITS;
const office = (...parts: string[]) =>
  zip([
    { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
    { name: "word/document.xml", data: Buffer.from("<w:document/>") },
    ...parts.map((name) => ({ name, data: Buffer.from("x") })),
  ]);

describe("active content in files of knowledge sources (ADR 0394)", () => {
  it("refuses Office files with macros, ActiveX or embedded programs, and keeps embedded objects", () => {
    expect(checkFile(office("word/vbaProject.bin"), "docx", limits)).toBe("active_content");
    expect(checkFile(office("word/activeX/activeX1.xml"), "docx", limits)).toBe("active_content");
    expect(checkFile(office("word/embeddings/setup.exe"), "docx", limits)).toBe("active_content");
    expect(checkFile(office("word/embeddings/Book1.xlsm"), "docx", limits)).toBe("active_content");
    // An old chart or a Visio drawing stays: the scanner reads it, Docling never opens it.
    expect(
      checkFile(
        office("word/embeddings/oleObject1.bin", "word/embeddings/Microsoft_Excel_Worksheet.xlsx"),
        "docx",
        limits,
      ),
    ).toBeNull();
  });

  it("refuses PDFs with scripts, launch actions or embedded files, also escaped or compressed", () => {
    expect(checkFile(pdf("<< /Type /Catalog >>"), "pdf", limits)).toBeNull();
    expect(checkFile(pdf("<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>"), "pdf", limits)).toBe(
      "active_content",
    );
    expect(checkFile(pdf("<< /OpenAction << /S /Launch /F (cmd.exe) >> >>"), "pdf", limits)).toBe("active_content");
    expect(checkFile(pdf("<< /Names << /EmbeddedFiles 3 0 R >> >>"), "pdf", limits)).toBe("active_content");
    // A name with #xx escapes is the same name.
    expect(checkFile(pdf("<< /S /J#61vaScript >>"), "pdf", limits)).toBe("active_content");
    // Hidden in a compressed object stream.
    expect(
      checkFile(pdf("<< /Type /Catalog >>", "<< /S /JavaScript /JS (this.exportDataObject()) >>"), "pdf", limits),
    ).toBe("active_content");
    expect(checkFile(pdf("<< /Type /Catalog >>", "<< /Type /Page /Contents 4 0 R >>"), "pdf", limits)).toBeNull();
  });
});

describe("PDF streams that could hide active content", () => {
  /** A PDF with one stream of the given dictionary entries and body. */
  const withStream = (dict: string, body: Buffer) =>
    Buffer.concat([
      Buffer.from(
        `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n2 0 obj\n<< ${dict} /Length ${body.length} >>\nstream\n`,
        "latin1",
      ),
      body,
      Buffer.from("\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n", "latin1"),
    ]);
  const script = "<< /S /JavaScript /JS (app.alert(1)) >>";
  const a85 = (b: Buffer) => {
    let out = "";
    for (let i = 0; i < b.length; i += 4) {
      const chunk = Buffer.concat([b.subarray(i, i + 4), Buffer.alloc(4)]).subarray(0, 4);
      let n = chunk.readUInt32BE(0);
      const digits: string[] = [];
      for (let k = 0; k < 5; k++) {
        digits.unshift(String.fromCharCode((n % 85) + 33));
        n = Math.floor(n / 85);
      }
      out += digits.join("").slice(0, Math.min(5, b.length - i + 1));
    }
    return Buffer.from(out + "~>", "latin1");
  };

  it("read object streams through ASCIIHex, ASCII85 and Flate, also cut short", () => {
    expect(
      checkFile(
        withStream("/Type /ObjStm /Filter /ASCIIHexDecode", Buffer.from(Buffer.from(script).toString("hex") + ">")),
        "pdf",
        limits,
      ),
    ).toBe("active_content");
    expect(
      checkFile(
        withStream("/Type /ObjStm /Filter [ /ASCII85Decode /FlateDecode ]", a85(deflateSync(script))),
        "pdf",
        limits,
      ),
    ).toBe("active_content");
    const flate = deflateSync(script);
    expect(
      checkFile(withStream("/Type /ObjStm /Filter /FlateDecode", flate.subarray(0, flate.length - 4)), "pdf", limits),
    ).toBe("active_content");
    expect(
      checkFile(withStream("/Type /ObjStm /Filter /FlateDecode", deflateSync("<< /Type /Page >>")), "pdf", limits),
    ).toBeNull();
  });

  it("refuse an object stream that can't be read whole: too large, LZW, a predictor", () => {
    const big = deflateSync(Buffer.concat([Buffer.alloc(3 * 1048576, 32), Buffer.from(script)]));
    expect(
      checkFile(withStream("/Type /ObjStm /Filter /FlateDecode", big), "pdf", { ...limits, maxUnpackedMb: 1 }),
    ).toBe("unpacked_too_large");
    expect(checkFile(withStream("/Type /ObjStm /Filter /LZWDecode", Buffer.from("\x80\x0b\x60")), "pdf", limits)).toBe(
      "active_content",
    );
    expect(
      checkFile(
        withStream("/Type /ObjStm /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >>", deflateSync("x")),
        "pdf",
        limits,
      ),
    ).toBe("active_content");
  });

  it("leave pictures and pages alone", () => {
    expect(
      checkFile(
        withStream("/Type /XObject /Subtype /Image /Filter /DCTDecode", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])),
        "pdf",
        limits,
      ),
    ).toBeNull();
    expect(checkFile(withStream("/Filter /LZWDecode", Buffer.from("\x80\x0b\x60")), "pdf", limits)).toBeNull();
    expect(
      checkFile(withStream("/Filter /FlateDecode", deflateSync("BT /F1 12 Tf (Hello) Tj ET")), "pdf", limits),
    ).toBeNull();
  });
});

describe("the malware scanner (ADR 0394)", () => {
  const clamd = fakeClamd();
  let address: string;
  beforeAll(async () => {
    address = await clamd.start();
  });
  afterAll(() => clamd.stop());

  it("streams a file to clamd and reads its verdict", async () => {
    const scanner = new ClamdScanner({ address });
    expect(await scanner.scan(Buffer.from("# Travel policy\n\nTake the train."))).toEqual({ clean: true });
    // Larger than one chunk, with the test string at the end.
    expect(await scanner.scan(Buffer.concat([Buffer.alloc(200_000, 0x20), Buffer.from(EICAR)]))).toEqual({
      clean: false,
      signature: "Eicar-Test-Signature",
      limit: false,
    });
  });

  it("makes the file wait when clamd doesn't answer, and never passes it", async () => {
    clamd.state.down = true;
    try {
      await expect(new ClamdScanner({ address }).scan(Buffer.from("text"))).rejects.toBeInstanceOf(ScannerUnavailable);
    } finally {
      clamd.state.down = false;
    }
    await expect(new ClamdScanner({ address: "tcp://127.0.0.1:1" }).scan(Buffer.from("text"))).rejects.toBeInstanceOf(
      ScannerUnavailable,
    );
  });

  it("tells malware from a file past the scanner's limits", () => {
    expect(verdict("stream: OK")).toEqual({ clean: true });
    expect(verdict("stream: Win.Trojan.Agent-123 FOUND")).toEqual({
      clean: false,
      signature: "Win.Trojan.Agent-123",
      limit: false,
    });
    expect(verdict("stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND")).toMatchObject({
      clean: false,
      limit: true,
    });
    expect(verdict("INSTREAM size limit exceeded. ERROR")).toMatchObject({ clean: false, limit: true });
    expect(() => verdict("UNKNOWN COMMAND")).toThrow(ScannerUnavailable);
  });
});

describe("pictures drawn anew (ADR 0394)", () => {
  it("keeps the pixels and drops what rode along", async () => {
    const picture = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 40, b: 40 } },
    })
      .png()
      .withMetadata({ exif: { IFD0: { ImageDescription: "secret-note" } } })
      .toBuffer();
    // A polyglot: a zip appended behind the picture.
    const polyglot = Buffer.concat([picture, zip([{ name: "payload.txt", data: Buffer.from("hidden-payload") }])]);
    const redrawn = (await redraw(polyglot, 1_000_000))!;
    expect(redrawn.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(redrawn.includes("hidden-payload")).toBe(false);
    expect(redrawn.includes("secret-note")).toBe(false);
    expect(await sharp(redrawn).metadata()).toMatchObject({ width: 40, height: 30 });
  });

  it("refuses what the decoder can't read or what has too many pixels", async () => {
    expect(await redraw(Buffer.from("not a picture"), 1_000_000)).toBeNull();
    const big = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#fff" } })
      .png()
      .toBuffer();
    expect(await redraw(big, 10_000)).toBeNull();
  });
});
