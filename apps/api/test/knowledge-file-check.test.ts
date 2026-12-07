import { describe, expect, it } from "vitest";
import { DEFAULT_FILE_LIMITS, checkFile, imageSize, parseLimits } from "../src/knowledge/file-check.js";
import { png, zip } from "./file-fixtures.js";

const docx = (extra: { name: string; data?: Buffer; size?: number; compressed?: number }[] = []) =>
  zip([
    { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
    { name: "word/document.xml", data: Buffer.from("<w:document/>") },
    ...extra,
  ]);

describe("files from knowledge sources are checked by their bytes (ADR 0393)", () => {
  const limits = DEFAULT_FILE_LIMITS;

  it("take what their name says", () => {
    expect(checkFile(Buffer.from("%PDF-1.7 fake"), "pdf", limits)).toBeNull();
    expect(checkFile(Buffer.from("# Travel\n\nTake the train."), "md", limits)).toBeNull();
    expect(checkFile(Buffer.from("name;amount\nTrain;12\n"), "csv", limits)).toBeNull();
    expect(checkFile(Buffer.from("<html><body>Policy</body></html>"), "html", limits)).toBeNull();
    expect(checkFile(docx(), "docx", limits)).toBeNull();
    expect(checkFile(png(800, 600), "png", limits)).toBeNull();
  });

  it("refuse a file whose bytes are something else", () => {
    // A program or an archive renamed to a document or a picture.
    const elf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]), Buffer.alloc(64)]);
    expect(checkFile(elf, "txt", limits)).toBe("file_type_mismatch");
    expect(checkFile(elf, "pdf", limits)).toBe("file_type_mismatch");
    expect(checkFile(Buffer.from("%PDF-1.7 fake"), "docx", limits)).toBe("file_type_mismatch");
    expect(checkFile(docx(), "md", limits)).toBe("file_type_mismatch");
    expect(checkFile(Buffer.from("plain words"), "png", limits)).toBe("file_type_mismatch");
    // A Word file called a presentation, and a zip without Office's parts.
    expect(checkFile(docx(), "pptx", limits)).toBe("file_type_mismatch");
    expect(checkFile(zip([{ name: "payload.exe", data: Buffer.from("MZ") }]), "docx", limits)).toBe(
      "file_type_mismatch",
    );
    expect(checkFile(Buffer.from("PK\u0003\u0004 truncated"), "xlsx", limits)).toBe("file_type_mismatch");
    // UTF-16 text keeps its NUL bytes and is still text.
    expect(
      checkFile(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Policy", "utf16le")]), "txt", limits),
    ).toBeNull();
  });

  it("refuse Office files that unpack into too much or too many parts", () => {
    // One part claims a thousandfold unpacking: a zip bomb.
    expect(
      checkFile(
        docx([{ name: "word/media/big.bin", data: Buffer.alloc(10), size: 50 * 1048576, compressed: 10 }]),
        "docx",
        limits,
      ),
    ).toBe("unpacked_too_large");
    // Everything together beyond the limit.
    expect(
      checkFile(
        docx([{ name: "word/a.xml", data: Buffer.alloc(10), size: 2 * 1048576, compressed: 1048576 }]),
        "docx",
        { ...limits, maxUnpackedMb: 1 },
      ),
    ).toBe("unpacked_too_large");
    // More parts than allowed.
    expect(checkFile(docx(), "docx", { ...limits, maxEntries: 1 })).toBe("unpacked_too_large");
  });

  it("refuse pictures with more pixels than allowed and read the sizes of every kind", () => {
    expect(checkFile(png(10_000, 10_000), "png", limits)).toBe("image_too_large");
    expect(checkFile(png(2000, 2000), "png", { ...limits, maxImageMegapixels: 1 })).toBe("image_too_large");

    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x58, 0x03, 0x20, 0x03,
    ]);
    expect(imageSize(jpeg, "jpg")).toEqual({ width: 800, height: 600 });
    const bmp = Buffer.alloc(54);
    bmp.write("BM", 0, "latin1");
    bmp.writeInt32LE(640, 18);
    bmp.writeInt32LE(-480, 22);
    expect(imageSize(bmp, "bmp")).toEqual({ width: 640, height: 480 });
    const webp = Buffer.alloc(30);
    webp.write("RIFF", 0, "latin1");
    webp.write("WEBPVP8X", 8, "latin1");
    webp.writeUIntLE(1023, 24, 3);
    webp.writeUIntLE(767, 27, 3);
    expect(imageSize(webp, "webp")).toEqual({ width: 1024, height: 768 });
    const tiff = Buffer.alloc(40);
    tiff.write("II", 0, "latin1");
    tiff.writeUInt16LE(42, 2);
    tiff.writeUInt32LE(8, 4);
    tiff.writeUInt16LE(2, 8);
    tiff.writeUInt16LE(256, 10);
    tiff.writeUInt16LE(3, 12);
    tiff.writeUInt16LE(300, 18);
    tiff.writeUInt16LE(257, 22);
    tiff.writeUInt16LE(4, 24);
    tiff.writeUInt32LE(200, 30);
    expect(imageSize(tiff, "tiff")).toEqual({ width: 300, height: 200 });
  });

  it("read the platform's limits, falling back on the defaults for anything out of range", () => {
    expect(parseLimits(undefined)).toEqual(DEFAULT_FILE_LIMITS);
    expect(parseLimits({ maxFileMb: 20, maxUnpackedMb: -1, maxEntries: "many", maxImageMegapixels: 12 })).toEqual({
      ...DEFAULT_FILE_LIMITS,
      maxFileMb: 20,
      maxImageMegapixels: 12,
    });
  });
});
