import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ClamdScanner } from "../src/security/clamav.js";
import { DEFAULT_FILE_LIMITS, maxBytesFor } from "../src/knowledge/file-check.js";
import { pdfScan } from "../src/knowledge/pdf-pages.js";
import { scanFile } from "../src/knowledge/scan-large.js";
import { EICAR, fakeClamd, zip } from "./file-fixtures.js";

/** Files past the scanner's limit, scanned in parts and blocks; sizes by type (ADR 0475). */

let dir: string;
const clamd = fakeClamd();
let scanner: ClamdScanner;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "knowledge-scan-"));
  scanner = new ClamdScanner({ address: await clamd.start() });
});
afterAll(async () => {
  clamd.stop();
  await rm(dir, { recursive: true, force: true });
});

const MB = 1048576;
/** The scanner's limit in these tests: 1 MB, blocks of 1 MB (an eighth of it overlapping). */
const limits = { ...DEFAULT_FILE_LIMITS, scanBlockMb: 1 };

describe("scanning a file past the scanner's limit", () => {
  it("scans text in overlapping blocks and finds a signature across two of them", async () => {
    const file = join(dir, "big.csv");
    const before = Buffer.alloc(MB - 20, "a");
    await writeFile(file, Buffer.concat([before, Buffer.from(EICAR), Buffer.alloc(2 * MB, "b")]));
    const scanned = clamd.state.scanned;
    expect(await scanFile(scanner, file, "csv", limits, MB)).toMatchObject({ clean: false });
    const clean = join(dir, "clean.csv");
    await writeFile(clean, Buffer.alloc(3 * MB, "c"));
    expect(await scanFile(scanner, clean, "csv", limits, MB)).toEqual({ clean: true });
    expect(clamd.state.scanned - scanned).toBeGreaterThan(3);
  });

  it("scans an Office file part by part, and refuses other kinds it can't scan whole", async () => {
    const file = join(dir, "big.xlsx");
    await writeFile(
      file,
      zip([
        { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
        { name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(2 * MB, "x") },
        { name: "xl/media/a.bin", data: Buffer.from(EICAR) },
      ]),
    );
    expect(await scanFile(scanner, file, "xlsx", limits, MB)).toMatchObject({ clean: false });
    const picture = join(dir, "big.png");
    await writeFile(picture, Buffer.alloc(2 * MB));
    expect(await scanFile(scanner, picture, "png", limits, MB)).toBe("too_large_to_scan");
  });
});

describe("limits and checks of large files", () => {
  it("gives each type its own largest file, never above the server's ceiling", () => {
    const l = { ...DEFAULT_FILE_LIMITS, ceilingMb: 4096 };
    expect(maxBytesFor("csv", l)).toBe(4096 * MB);
    expect(maxBytesFor("xlsx", l)).toBe(2048 * MB);
    expect(maxBytesFor("pdf", l)).toBe(2048 * MB);
    expect(maxBytesFor("png", l)).toBe(50 * MB);
  });

  it("finds active content in a PDF read in blocks, also in an object stream it can't undo", async () => {
    const plain = join(dir, "plain.pdf");
    await writeFile(plain, "%PDF-1.7\n1 0 obj\n<< /Type /Pages /Count 2 >>\nendobj\n%%EOF\n");
    expect(await pdfScan(plain)).toEqual({ pages: 2, active: false, encrypted: false });
    const script = join(dir, "script.pdf");
    await writeFile(
      script,
      "%PDF-1.7\n1 0 obj\n<< /Type /Action /S /J#61vaScript /JS (app.alert(1)) >>\nendobj\n%%EOF\n",
    );
    expect((await pdfScan(script)).active).toBe(true);
    const broken = join(dir, "objstm.pdf");
    await writeFile(
      broken,
      "%PDF-1.7\n5 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Length 6 >>\nstream\nnozlib\nendstream\nendobj\n%%EOF\n",
    );
    expect((await pdfScan(broken)).active).toBe(true);
  });
});
