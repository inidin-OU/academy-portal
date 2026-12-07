import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isBuiltin } from "node:module";
import { deflateRawSync } from "node:zlib";
import { build } from "tsup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_FILE_LIMITS, forgetFileLimits } from "../src/knowledge/file-check.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { queueJob } from "../src/knowledge/intake-jobs.js";
import { splitMarkdown } from "../src/knowledge/chunks.js";
import { FULLTEXT_ONLY } from "../src/knowledge/markdown-stream.js";
import { csvRows } from "../src/knowledge/tables/csv.js";
import { odsRows } from "../src/knowledge/tables/ods.js";
import { readerHeapMb, readTable, refusal, type ReaderFailure } from "../src/knowledge/tables/read-table.js";
import { headerOf } from "../src/knowledge/tables/header.js";
import { xlsxRows, excelDate, percentOf, shapeOf } from "../src/knowledge/tables/xlsx.js";
import { XmlRefused, XmlStream } from "../src/knowledge/tables/xml.js";
import tsupConfig from "../tsup.config.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** The platform's own table reader (ADR 0473): CSV, XLSX and ODS row by row, in its own process. */

let dir: string;
let ctx: TestContext;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "knowledge-tables-"));
  ctx = await createTestApp();
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
  await ctx.close();
});

/** A zip of deflated parts, as spreadsheet programs write them. */
function deflatedZip(parts: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [n, text] of Object.entries(parts)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const name = Buffer.from(n);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function xlsx(rows: string, extra: Record<string, string> = {}): Buffer {
  return deflatedZip({
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml":
      '<workbook xmlns:r="r"><sheets><sheet name="Anlagen" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="x/styles" Target="styles.xml"/></Relationships>',
    "xl/sharedStrings.xml":
      "<sst><si><t>Anlage</t></si><si><t>Datum</t></si><si><r><t>Pumpe </t></r><r><t>&amp; Filter</t></r><rPh><t>x</t></rPh></si></sst>",
    "xl/styles.xml": '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    ...extra,
  });
}

const all = async <T>(it: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
};

describe("reading tables row by row", () => {
  it("reads CSV with quotes, line breaks in fields, its delimiter and both line ends", async () => {
    const file = join(dir, "a.csv");
    await writeFile(file, 'Kunde;Notiz\r\n"Müller; Söhne";"zwei\nZeilen"\r\nBeispiel AG;"sagt ""ja"""\nOhne;Ende');
    expect(await all(csvRows(file))).toEqual([
      ["Kunde", "Notiz"],
      ["Müller; Söhne", "zwei\nZeilen"],
      ["Beispiel AG", 'sagt "ja"'],
      ["Ohne", "Ende"],
    ]);
  });

  it("reads a CSV far larger than one block, a quoted field across the block's end", async () => {
    const file = join(dir, "big.csv");
    const rows = Array.from({ length: 60_000 }, (_, i) => `${i},"Wert ${i}, mit Komma",x`);
    await writeFile(file, `id,wert,z\n${rows.join("\n")}\n`);
    const read = await all(csvRows(file));
    expect(read).toHaveLength(60_001);
    expect(read[59_999]).toEqual(["59998", "Wert 59998, mit Komma", "x"]);
  });

  it("refuses a document type in XML and decodes the five entities only", () => {
    const seen: string[] = [];
    const xml = new XmlStream({ open: () => {}, close: () => {}, text: (t) => seen.push(t) });
    xml.write("<a>Pumpe &amp; Fil");
    xml.write("ter &#228;&#x20AC; &custom;</a>");
    xml.end();
    expect(seen.join("")).toBe("Pumpe & Filter ä€ &custom;");
    const bomb = new XmlStream({ open: () => {}, close: () => {}, text: () => {} });
    expect(() => bomb.write('<!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>')).toThrow(XmlRefused);
  });

  it("reads an XLSX's sheets: shared and inline strings, dates by their style, empty cells kept in place", async () => {
    const file = join(dir, "a.xlsx");
    await writeFile(
      file,
      xlsx(
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Was</t></is></c></row>' +
          '<row r="2"><c r="A2"><v>4711</v></c><c r="B2" s="1"><v>46326</v></c><c r="D2" t="s"><v>2</v></c></row>',
      ),
    );
    expect(await all(xlsxRows(file, 1 << 20))).toEqual([
      { sheet: "Anlagen" },
      { row: ["Anlage", "Datum", "Was"], at: 1 },
      { row: ["4711", "2026-10-31", "", "Pumpe & Filter"], at: 2 },
    ]);
    expect(excelDate(46326.5, false)).toBe("2026-10-31 12:00");
  });

  it("reads ODS with repeated rows and cells, skipping repeated emptiness", async () => {
    const file = join(dir, "a.ods");
    const content =
      '<office:document-content><office:body><office:spreadsheet><table:table table:name="Liste">' +
      '<table:table-row><table:table-cell office:value-type="string"><text:p>Anlage</text:p></table:table-cell><table:table-cell table:number-columns-repeated="3"/><table:table-cell office:value-type="date" office:date-value="2026-10-01"><text:p>01.10.26</text:p></table:table-cell></table:table-row>' +
      '<table:table-row table:number-rows-repeated="2"><table:table-cell office:value-type="float" office:value="4.2"><text:p>4,2</text:p></table:table-cell></table:table-row>' +
      '<table:table-row table:number-rows-repeated="1048570"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>' +
      "</table:table></office:spreadsheet></office:body></office:document-content>";
    await writeFile(
      file,
      deflatedZip({ mimetype: "application/vnd.oasis.opendocument.spreadsheet", "content.xml": content }),
    );
    expect(await all(odsRows(file, 1 << 20))).toEqual([
      { sheet: "Liste" },
      { row: ["Anlage", "", "", "", "2026-10-01"], at: 1 },
      { row: ["4.2"], at: 2 },
      { row: ["4.2"], at: 3 },
    ]);
  });
});

describe("headers, number formats and units kept (ADR 0542)", () => {
  const limits = { ...DEFAULT_FILE_LIMITS, vectorRowsPerSheet: 10, maxRowsPerSheet: 20 };

  it("reads what a number format shows besides the number", () => {
    expect(shapeOf("#,##0.00 [$€-407]")).toEqual({ kind: "unit", unit: "€" });
    expect(shapeOf("[$EUR] #,##0.00")).toEqual({ kind: "unit", unit: "EUR" });
    expect(shapeOf('0.0 "kg"')).toEqual({ kind: "unit", unit: "kg" });
    expect(shapeOf("0.00%")).toEqual({ kind: "percent" });
    expect(shapeOf("dd.mm.yyyy")).toEqual({ kind: "date" });
    expect(shapeOf("#,##0.00")).toBeNull();
    expect(["0.155", "1", "0.07", "-0.5", "1.5E-2"].map(percentOf)).toEqual(["15.5", "100", "7", "-50", "1.5"]);
  });

  it("joins a header over two rows, with and without merged cells, and leaves a plain header alone", () => {
    const rows = [
      ["Artikel", "Kosten", "", "Gewicht"],
      ["", "netto", "brutto", ""],
      ["Pumpe", "1200", "1428", "38"],
    ];
    const merged = [
      { r1: 1, c1: 0, r2: 2, c2: 0 },
      { r1: 1, c1: 1, r2: 1, c2: 2 },
      { r1: 1, c1: 3, r2: 2, c2: 3 },
    ];
    const joined = { header: ["Artikel", "Kosten › netto", "Kosten › brutto", "Gewicht"], rows: 2 };
    expect(headerOf(rows, merged)).toEqual(joined);
    expect(headerOf(rows)).toEqual(joined);
    expect(
      headerOf([
        ["Name", "Rolle"],
        ["Leitung", "Labor"],
        ["Technik", "Werkstatt"],
      ]),
    ).toEqual({
      header: ["Name", "Rolle"],
      rows: 1,
    });
    expect(
      headerOf([
        ["Gerät", "Stunden"],
        ["", "4"],
      ]),
    ).toEqual({ header: ["Gerät", "Stunden"], rows: 1 });
  });

  it("keeps an XLSX's merged header, amounts, percentages and units through the reader", async () => {
    const file = join(dir, "units.xlsx");
    const styles =
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="#,##0.00 [$€-407]"/><numFmt numFmtId="165" formatCode="0.0 &quot;kg&quot;"/></numFmts>' +
      '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="9"/></cellXfs></styleSheet>';
    const cell = (ref: string, text: string) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
    await writeFile(
      file,
      xlsx(
        `<row r="1">${cell("A1", "Gerät")}${cell("B1", "Kosten")}${cell("D1", "Gewicht")}${cell("E1", "Anteil")}</row>` +
          `<row r="2">${cell("B2", "netto")}${cell("C2", "brutto")}</row>` +
          '<row r="3"><c r="A3" t="inlineStr"><is><t>Zentrifuge</t></is></c><c r="B3" s="2"><v>1234.5</v></c><c r="C3" s="2"><v>1469.06</v></c><c r="D3" s="3"><v>38</v></c><c r="E3" s="4"><v>0.155</v></c></row>' +
          '</sheetData><mergeCells count="4"><mergeCell ref="A1:A2"/><mergeCell ref="B1:C1"/><mergeCell ref="D1:D2"/><mergeCell ref="E1:E2"/></mergeCells><sheetData>',
        { "xl/styles.xml": styles },
      ),
    );
    const read = await readTable(file, "xlsx", limits, dir);
    if (!("markdownFile" in read)) throw new Error(`refused: ${read.skipped}`);
    const md = await readFile(read.markdownFile, "utf8");
    expect(md).toContain("| # | Gerät | Kosten › netto | Kosten › brutto | Gewicht | Anteil |");
    expect(md).toContain("| 3 | Zentrifuge | 1234.5 € | 1469.06 € | 38 kg | 15.5% |");
    expect(md).toContain("- Kosten › netto: number (€), 1234.5 to 1234.5");
    expect(md).toContain("- Gewicht: number (kg), 38 to 38");
    expect(md).toContain("- Anteil: number (%), 15.5 to 15.5");
    expect(md).toContain("1 rows, 5 columns.");
  });

  it("keeps an ODS's currency, percentage and spanned header", async () => {
    const file = join(dir, "units.ods");
    const text = (t: string, attrs = "") =>
      `<table:table-cell office:value-type="string"${attrs}><text:p>${t}</text:p></table:table-cell>`;
    const content =
      '<office:document-content><office:body><office:spreadsheet><table:table table:name="Labor">' +
      `<table:table-row>${text("Probe")}${text("Gebühr", ' table:number-columns-spanned="2"')}<table:covered-table-cell/></table:table-row>` +
      `<table:table-row><table:table-cell/>${text("Grund")}${text("Zuschlag")}</table:table-row>` +
      `<table:table-row>${text("P-1")}<table:table-cell office:value-type="currency" office:currency="EUR" office:value="80"><text:p>80,00 €</text:p></table:table-cell>` +
      '<table:table-cell office:value-type="percentage" office:value="0.2"><text:p>20 %</text:p></table:table-cell></table:table-row>' +
      "</table:table></office:spreadsheet></office:body></office:document-content>";
    await writeFile(
      file,
      deflatedZip({ mimetype: "application/vnd.oasis.opendocument.spreadsheet", "content.xml": content }),
    );
    const events = await all(odsRows(file, 1 << 20));
    expect(events).toContainEqual({ merges: [{ r1: 1, c1: 1, r2: 1, c2: 2 }] });
    expect(events).toContainEqual({ row: ["P-1", "80 EUR", "20%"], at: 3 });
    const read = await readTable(file, "ods", limits, dir);
    if (!("markdownFile" in read)) throw new Error(`refused: ${read.skipped}`);
    expect(await readFile(read.markdownFile, "utf8")).toContain("| # | Probe | Gebühr › Grund | Gebühr › Zuschlag |");
  });

  it("joins a CSV's header over two rows and keeps rows past the first ones in order", async () => {
    const file = join(dir, "two-rows.csv");
    const rows = Array.from({ length: 6 }, (_, i) => `Gerät ${i + 1},${100 + i},${10 + i}`);
    await writeFile(file, `Gerät,Laufzeit (h),\n,gesamt,seit Wartung\n${rows.join("\n")}\n`);
    const read = await readTable(file, "csv", limits, dir);
    if (!("markdownFile" in read)) throw new Error(`refused: ${read.skipped}`);
    const md = await readFile(read.markdownFile, "utf8");
    expect(md).toContain("| # | Gerät | Laufzeit (h) › gesamt | Laufzeit (h) › seit Wartung |");
    expect(md).toContain(
      "| 3 | Gerät 1 | 100 | 10 |\n| 4 | Gerät 2 | 101 | 11 |\n| 5 | Gerät 3 | 102 | 12 |\n| 6 | Gerät 4 |",
    );
    expect(md).toContain("6 rows, 3 columns.");
    expect(md).toContain("- Laufzeit (h) › gesamt: number (h), 100 to 105");
  });
});

describe("the table reader's process", () => {
  const limits = { ...DEFAULT_FILE_LIMITS, vectorRowsPerSheet: 10, maxRowsPerSheet: 20 };

  it("writes each sheet's profile and rows; a big sheet's rows for full text only, rows past the most counted", async () => {
    const file = join(dir, "kunden.csv");
    const rows = Array.from(
      { length: 25 },
      (_, i) => `Firma ${i + 1} GmbH,2026-10-${String((i % 28) + 1).padStart(2, "0")},${i},x${i}@example.com`,
    );
    await writeFile(file, `Kunde,Datum,Menge,E-Mail\n${rows.join("\n")}\n`);
    const read = await readTable(file, "csv", limits, dir);
    if (!("markdownFile" in read)) throw new Error(`refused: ${read.skipped}`);
    expect(read.cut).toEqual({ reason: "limit_rows", count: 5 });
    const md = await readFile(read.markdownFile, "utf8");
    expect(md).toContain(
      '# Table\n\n<!-- academy:loc {"sheet":"Table"} -->\n\n## Table profile\n\n20 rows, 4 columns.',
    );
    expect(md).toContain("- Datum: date, 2026-10-01 to 2026-10-20");
    expect(md).toContain("- Menge: number (no unit given), 0 to 19");
    expect(md).toContain('- Kunde: text; e.g. "Firma 1 GmbH"');
    // A column about people shows no examples.
    expect(md).toMatch(/- E-Mail: text\n/);
    expect(md).toContain(
      `${FULLTEXT_ONLY}\n| # | Kunde | Datum | Menge | E-Mail |\n|---|---|---|---|---|\n| 2 | Firma 1 GmbH |`,
    );
    const passages = splitMarkdown(md);
    expect(passages[0]).toMatchObject({ heading: "Table › Table profile", location: { sheet: "Table" } });
    expect(passages[0]!.vector).toBeUndefined();
    const rowPassages = passages.filter((p) => p.heading.startsWith("Table › Rows"));
    expect(rowPassages[0]).toMatchObject({
      heading: "Table › Rows › 2–21",
      vector: false,
      location: { sheet: "Table", rows: [2, 21] },
    });
  });

  it("refuses a workbook that declares a document type, and a renamed file", async () => {
    const file = join(dir, "doctype.xlsx");
    await writeFile(
      file,
      xlsx("", { "xl/workbook.xml": '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><workbook>&a;</workbook>' }),
    );
    expect(await readTable(file, "xlsx", limits, dir)).toEqual({ skipped: "table_unreadable" });
    const broken = join(dir, "broken.xlsx");
    await writeFile(broken, "no zip");
    expect(await readTable(broken, "xlsx", limits, dir)).toEqual({ skipped: "table_unreadable" });
  });
});

describe("the build's table reader under the permission model", () => {
  const limits = { ...DEFAULT_FILE_LIMITS, vectorRowsPerSheet: 10, maxRowsPerSheet: 20 };
  let built: string;
  beforeAll(async () => {
    // The build's own settings (tsup.config.ts), into a folder of the test's.
    const configs = (Array.isArray(tsupConfig) ? tsupConfig : [tsupConfig]) as Record<string, unknown>[];
    const reader = configs.find((c) => c.outDir === "dist-table-reader");
    if (!reader) throw new Error("tsup.config.ts builds no table reader");
    const outDir = join(dir, "dist-table-reader");
    await build({ ...reader, outDir, config: false, silent: true });
    built = join(outDir, "reader-cli.mjs");
  }, 60_000);

  it("is one file that imports Node's own modules only: it may read nothing else", async () => {
    const code = await readFile(built, "utf8");
    const imports = [...code.matchAll(/^\s*import\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/gm)].map((m) => m[1]!);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((i) => !isBuiltin(i))).toEqual([]);
  });

  it("reads a small CSV and XLSX with only the table and its one file readable", async () => {
    const failures: ReaderFailure[] = [];
    const csv = join(dir, "built.csv");
    await writeFile(csv, "Anlage,Stunden\nPumpe,3\nFilter,4\n");
    const fromCsv = await readTable(csv, "csv", limits, dir, {
      failed: (f) => failures.push(f),
      reader: async () => built,
    });
    if (!("markdownFile" in fromCsv)) throw new Error(`skipped: ${fromCsv.skipped} ${JSON.stringify(failures)}`);
    expect(await readFile(fromCsv.markdownFile, "utf8")).toContain("| 3 | Filter | 4 |");
    const book = join(dir, "built.xlsx");
    await writeFile(
      book,
      xlsx('<row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c></row>'),
    );
    const fromXlsx = await readTable(book, "xlsx", limits, dir, {
      failed: (f) => failures.push(f),
      reader: async () => built,
    });
    if (!("markdownFile" in fromXlsx)) throw new Error(`skipped: ${fromXlsx.skipped} ${JSON.stringify(failures)}`);
    expect(await readFile(fromXlsx.markdownFile, "utf8")).toContain("| 2 | Pumpe & Filter |");
    expect(failures).toEqual([]);
  });

  it("a reader that may not load its code failed itself: not a table too large, and it says why", async () => {
    const split = await mkdtemp(join(dir, "split-"));
    await writeFile(join(split, "part.mjs"), "export const x = 1;\n");
    await writeFile(join(split, "main.mjs"), 'import { x } from "./part.mjs";\nconsole.log(x);\n');
    const csv = join(dir, "split.csv");
    await writeFile(csv, "a\n1\n");
    const failures: ReaderFailure[] = [];
    const read = await readTable(csv, "csv", limits, dir, {
      failed: (f) => failures.push(f),
      reader: async () => join(split, "main.mjs"),
    });
    expect(read).toEqual({ skipped: "table_reader_failed" });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ reason: "table_reader_failed", code: 1 });
    expect(failures[0]!.stderr).toContain("ERR_ACCESS_DENIED");
  });

  it("takes half of what the API's service may still use for its heap, between 256 MB and 1536 MB", () => {
    expect(readerHeapMb(8 * 1024 ** 3)).toBe(1536);
    expect(readerHeapMb(1024 ** 3)).toBe(512);
    expect(readerHeapMb(100 * 1024 ** 2)).toBe(256);
  });

  it("tells memory and deadline from a refusal and from a crash", () => {
    const oom =
      "<--- Last few GCs --->\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory";
    expect(refusal(null, "SIGABRT", oom)).toBe("table_too_large");
    expect(refusal(134, null, oom)).toBe("table_too_large");
    // The system's out-of-memory killer says nothing; the deadline kills it the same way.
    expect(refusal(null, "SIGKILL", "")).toBe("table_too_large");
    expect(refusal(null, "SIGKILL", "", true)).toBe("table_too_large");
    expect(refusal(2, null, '{"refused":true,"reason":"a part unpacks to too much"}')).toBe("unpacked_too_large");
    expect(refusal(2, null, '{"refused":true,"reason":"a document type"}')).toBe("table_unreadable");
    expect(refusal(1, null, '{"refused":false,"reason":"Cannot read properties of undefined"}')).toBe(
      "table_reader_failed",
    );
    expect(refusal(1, null, "Error: Access to this API has been restricted\n  code: 'ERR_ACCESS_DENIED'")).toBe(
      "table_reader_failed",
    );
  });
});

describe("tables through the intake (ADR 0473)", () => {
  it("keeps a big sheet's rows for full text, its profile with a vector, and shows rows past the most", async () => {
    const sql = ctx.services.sql;
    const tenant = (await signup(ctx.app)).user.tenantId;
    await sql`update tenants set knowledge_sources = true where id = ${tenant}`;
    const [connector] = await sql<{ id: string }[]>`
      insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
      values (${tenant}, 'Test', 'customer', 'test.seed', ${randomBytes(16).toString("hex")}, 'ck_test') returning id
    `;
    const [source] = await sql<{ id: string }[]>`
      insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenant}, ${connector!.id}, 'Files', '{}') returning id
    `;
    const [doc] = await sql<{ id: string }[]>`
      insert into knowledge_documents (tenant_id, source_id, external_id, path, title, etag)
      values (${tenant}, ${source!.id}, ${randomUUID()}, '/files/events.csv', 'events.csv', '1') returning id
    `;
    await sql`
      insert into platform_settings (key, value) values ('knowledgeFiles', ${sql.json({ vectorRowsPerSheet: 100, maxRowsPerSheet: 1000 })})
      on conflict (key) do update set value = excluded.value
    `;
    forgetFileLimits();
    try {
      await mkdir(intakeDir(), { recursive: true });
      const path = join(intakeDir(), randomUUID());
      const rows = Array.from(
        { length: 1200 },
        (_, i) => `T2026-${String(i).padStart(4, "0")}-E01;A-${i % 7};Filter gewechselt`,
      );
      await writeFile(path, `Ereignis;Anlage;Beschreibung\n${rows.join("\n")}\n`);
      await queueJob(sql, { tenantId: tenant, documentId: doc!.id, path, name: "events.csv" });
      await ctx.services.intake.idle();
      const [d] = await sql<{ status: string; cutPassages: number; cutReason: string | null }[]>`
        select status, cut_passages, cut_reason from knowledge_documents where id = ${doc!.id}
      `;
      expect(d).toEqual({ status: "pending", cutPassages: 200, cutReason: "limit_rows" });
      const chunks = await sql<{ heading: string; vector: boolean }[]>`
        select heading, vector from knowledge_document_chunks where document_id = ${doc!.id} order by seq
      `;
      expect(chunks[0]).toEqual({ heading: "Table › Table profile", vector: true });
      expect(chunks.slice(1).every((c) => !c.vector && c.heading.startsWith("Table › Rows › "))).toBe(true);
      expect(chunks.at(-1)!.heading).toMatch(/–1001$/);
    } finally {
      await sql`delete from platform_settings where key = 'knowledgeFiles'`;
      forgetFileLimits();
    }
  });
});
