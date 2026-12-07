import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { splitMarkdown } from "../src/knowledge/chunks.js";
import { DEFAULT_FILE_LIMITS, checkFile } from "../src/knowledge/file-check.js";
import { checkFileAt } from "../src/knowledge/file-check-path.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { queueJob } from "../src/knowledge/intake-jobs.js";
import { pdfScan } from "../src/knowledge/pdf-pages.js";
import { PAGE_BREAK, addGap, isPartial, locationLine, locationOf, markPages } from "../src/knowledge/read-gaps.js";
import { refusedFile } from "../src/knowledge/receive.js";
import { firstPassages } from "../src/knowledge/search.js";
import { readTable } from "../src/knowledge/tables/read-table.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * What a reading couldn't read, and where each passage stands (ADR 0511): the test matrix's IN-02
 * (encrypted, broken, unsupported files), IN-03 (a scan with unreadable pages, a table with empty
 * rows) and IN-05 (a presentation's notes and pictures), with small files made here.
 */

let dir: string;
let ctx: TestContext;
let docling: Server;
/** What the stand-in answers next, and the fields of the calls it got. */
let next: { status: string; md: string; errors?: Record<string, unknown>[] } = { status: "success", md: "" };
const asked: Record<string, string[]>[] = [];

function fakeDocling(): Promise<string> {
  docling = createServer((req, res) => {
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "POST" && req.url === "/v1/convert/file/async") {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString("latin1")));
      req.on("end", () => {
        const fields: Record<string, string[]> = {};
        for (const m of body.matchAll(/name="([a-z_]+)"\r\n\r\n([^\r]*)/g)) (fields[m[1]!] ??= []).push(m[2]!);
        asked.push(fields);
        json({ task_id: "t1", task_status: "pending" });
      });
      return;
    }
    if (req.url === "/v1/status/poll/t1") return json({ task_id: "t1", task_status: "success" });
    if (req.url === "/v1/result/t1")
      return json({ status: next.status, document: { md_content: next.md }, errors: next.errors ?? [] });
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    docling.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(docling.address() as AddressInfo).port}`)),
  );
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "knowledge-gaps-"));
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, doclingUrl: await fakeDocling() } });
});
afterAll(async () => {
  await ctx.close();
  docling.close();
  await rm(dir, { recursive: true, force: true });
});

/** A PDF's skeleton of `pages` pages; `trailer` goes into its trailer (an /Encrypt entry). */
function pdf(pages: number, trailer = ""): Buffer {
  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj`,
    `2 0 obj\n<< /Type /Pages /Count ${pages} /Kids [] >>\nendobj`,
  ];
  for (let i = 0; i < pages; i++) objects.push(`${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj`);
  return Buffer.from(`%PDF-1.7\n${objects.join("\n")}\ntrailer\n<< /Root 1 0 R ${trailer}>>\n%%EOF\n`, "latin1");
}

/** A zip of deflated parts, as Office programs write them. */
function zip(parts: Record<string, string>): Buffer {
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

/** An OLE compound file's start, and its directory naming a stream (an Office file saved with a password). */
function ole(stream: string): Buffer {
  const head = Buffer.alloc(512);
  head.writeUInt32BE(0xd0cf11e0, 0);
  head.writeUInt32BE(0xa1b11ae1, 4);
  return Buffer.concat([head, Buffer.from(stream, "utf16le"), Buffer.alloc(64)]);
}

/**
 * A presentation of `slides` slide parts, shown in `order` (slide part numbers; default 1…n), with
 * speaker notes for the slide parts in `notes`. The notes pages are numbered apart from the slides
 * and found only through each slide's relations, as PowerPoint writes them; `broken`: slide parts
 * whose notes page is named but missing.
 */
function pptx(
  slides: number,
  notes: Record<number, string> = {},
  opts: { order?: number[]; broken?: number[] } = {},
): Buffer {
  const order = opts.order ?? Array.from({ length: slides }, (_, i) => i + 1);
  const parts: Record<string, string> = {
    "[Content_Types].xml": "<Types/>",
    "ppt/presentation.xml": `<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst>${order
      .map((n, i) => `<p:sldId id="${256 + i}" r:id="rId${n + 10}"/>`)
      .join("")}</p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": `<Relationships>${order
      .map((n) => `<Relationship Id="rId${n + 10}" Type="x/slide" Target="slides/slide${n}.xml"/>`)
      .join("")}</Relationships>`,
  };
  for (let i = 1; i <= slides; i++) parts[`ppt/slides/slide${i}.xml`] = `<p:sld>Folie ${i}</p:sld>`;
  let page = 0;
  const named = [...Object.keys(notes).map(Number), ...(opts.broken ?? [])];
  for (const n of named) {
    page++;
    parts[`ppt/slides/_rels/slide${n}.xml.rels`] =
      `<Relationships><Relationship Id="rId1" Type="x/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${page}.xml"/></Relationships>`;
    if (opts.broken?.includes(n)) continue;
    const sp = (type: string, text: string) =>
      `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${text
        .split("\n")
        .map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`)
        .join("")}</p:txBody></p:sp>`;
    parts[`ppt/notesSlides/notesSlide${page}.xml`] =
      `<p:notes xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>${sp("sldImg", "")}${sp("body", notes[n]!)}${sp("sldNum", String(n))}</p:spTree></p:cSld></p:notes>`;
  }
  return zip(parts);
}

/** A PNG of a single colour, `width` × `height`, made here. */
const png = async (width: number, height: number, red: number) =>
  (await import("sharp"))
    .default({ create: { width, height, channels: 3, background: { r: red, g: 10, b: 10 } } })
    .png()
    .toBuffer();
/** A picture as Docling embeds it in its Markdown. */
const embedded = (data: Buffer) => `![Image](data:image/png;base64,${data.toString("base64")})`;

describe("places and gaps (ADR 0511)", () => {
  it("gives each part its page only when every page gave one, else the run, never a guess", () => {
    const exact = markPages(`Eins${PAGE_BREAK}Zwei${PAGE_BREAK}Drei`, { first: 4, count: 3, unit: "page" });
    expect(exact.withoutText).toBe(0);
    expect(splitMarkdown(exact.markdown).map((p) => p.location)).toEqual([
      { pages: [4, 4] },
      { pages: [5, 5] },
      { pages: [6, 6] },
    ]);
    const run = markPages(`Eins${PAGE_BREAK}Drei`, { first: 1, count: 3, unit: "page" });
    expect(run.withoutText).toBe(1);
    expect(splitMarkdown(run.markdown).map((p) => p.location)).toEqual([{ pages: [1, 3] }]);
    const unknown = markPages(`Eins${PAGE_BREAK}Zwei`, { first: 1, count: null, unit: "page" });
    expect(unknown.markdown).not.toContain("academy:");
    expect(splitMarkdown(unknown.markdown).every((p) => p.location === undefined)).toBe(true);
  });

  it("cuts a paragraph at a page, keeps a table's header across it, and reads only its own lines as places", () => {
    const md = [
      locationLine({ pages: [1, 1] }),
      "Ein Satz auf Seite eins.",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      locationLine({ pages: [2, 2] }),
      "| 3 | 4 |",
      "Weiter auf Seite zwei.",
    ].join("\n");
    const passages = splitMarkdown(md);
    expect(passages.map((p) => [p.text, p.location])).toEqual([
      ["Ein Satz auf Seite eins.", { pages: [1, 1] }],
      ["| A | B |\n|---|---|\n| 1 | 2 |", { pages: [1, 1] }],
      ["| A | B |\n|---|---|\n| 3 | 4 |", { pages: [2, 2] }],
      ["Weiter auf Seite zwei.", { pages: [2, 2] }],
    ]);
    // A sheet name can't end the comment early; a look-alike in the text is no place.
    expect(locationOf(locationLine({ sheet: "a --> b" }))).toEqual({ sheet: "a --> b" });
    expect(locationOf("<!-- academy:loc {nope} -->")).toBeNull();
    expect(locationOf('text <!-- academy:loc {"slide":2} -->')).toBeNull();
  });

  it("adds up gaps of the same reason and counts a document read in part", () => {
    const gaps = addGap([], "pictures_unread", 2);
    addGap(gaps, "pictures_unread", 3);
    addGap(gaps, "notes_unread", 0);
    expect(gaps).toEqual([{ reason: "pictures_unread", count: 5 }]);
    expect(isPartial(0, [])).toBe(false);
    expect(isPartial(0, null)).toBe(false);
    expect(isPartial(3, [])).toBe(true);
    expect(isPartial(0, gaps)).toBe(true);
  });
});

describe("pages, notes, formulas and encrypted spreadsheets (ADR 0529)", () => {
  it("skips the pages Docling named as failed and still gives the others their page", () => {
    const read = markPages(`Eins${PAGE_BREAK}Drei`, { first: 1, count: 3, unit: "page", failed: [2] });
    expect(read.withoutText).toBe(0);
    expect(splitMarkdown(read.markdown).map((p) => [p.text, p.location])).toEqual([
      ["Eins", { pages: [1, 1] }],
      ["Drei", { pages: [3, 3] }],
    ]);
    // A failed page outside the run says nothing about it; one part too few is still a run.
    const run = markPages(`Eins${PAGE_BREAK}Zwei`, { first: 1, count: 4, unit: "page", failed: [3, 9] });
    expect(run.withoutText).toBe(1);
    expect(splitMarkdown(run.markdown).map((p) => p.location)).toEqual([{ pages: [1, 4] }]);
  });

  it("puts text of a slide after its part, or at the end with its own slide when the parts don't match", () => {
    const after = new Map([[2, "Notiz zwei"]]);
    const placeOf = (markdown: string, text: string) =>
      splitMarkdown(markdown).find((p) => p.text.includes(text))?.location;
    const exact = markPages(`Eins${PAGE_BREAK}Zwei`, { first: 1, count: 2, unit: "slide", after });
    expect(exact.markdown.indexOf("Notiz zwei")).toBeGreaterThan(exact.markdown.indexOf("Zwei"));
    expect(placeOf(exact.markdown, "Eins")).toEqual({ slide: 1 });
    expect(placeOf(exact.markdown, "Notiz zwei")).toEqual({ slide: 2 });
    const loose = markPages("Eins", { first: 1, count: 3, unit: "slide", after });
    expect(placeOf(loose.markdown, "Eins")).toBeUndefined();
    expect(placeOf(loose.markdown, "Notiz zwei")).toEqual({ slide: 2 });
    expect(after.size).toBe(1);
  });

  it("keeps the pages of a gap sorted, once, and at most a hundred", () => {
    const gaps = addGap([], "ocr_failed", 2, [7, 3]);
    addGap(gaps, "ocr_failed", 1, [3]);
    expect(gaps).toEqual([{ reason: "ocr_failed", count: 3, pages: [3, 7] }]);
    const many = addGap(
      [],
      "reader_partial",
      300,
      Array.from({ length: 300 }, (_, i) => 300 - i),
    );
    expect(many[0]!.pages).toHaveLength(100);
    expect(many[0]!.pages![0]).toBe(1);
  });

  it("refuses an OpenDocument spreadsheet saved with a password, and not one without", async () => {
    const ods = (manifest: string) =>
      zip({
        mimetype: "application/vnd.oasis.opendocument.spreadsheet",
        "content.xml": "<office:document-content/>",
        "META-INF/manifest.xml": `<manifest:manifest xmlns:manifest="m"><manifest:file-entry manifest:full-path="content.xml">${manifest}</manifest:file-entry></manifest:manifest>`,
      });
    const locked = ods('<manifest:encryption-data manifest:checksum-type="SHA1/1K"/>');
    expect(checkFile(locked, "ods", DEFAULT_FILE_LIMITS)).toBe("encrypted");
    expect(checkFile(ods(""), "ods", DEFAULT_FILE_LIMITS)).toBeNull();
    const file = join(dir, "locked.ods");
    await writeFile(file, locked);
    expect(await checkFileAt(file, "ods", DEFAULT_FILE_LIMITS)).toBe("encrypted");
  });

  it("counts cells with a formula but no stored value, in XLSX and ODS", async () => {
    const xlsx = join(dir, "formeln.xlsx");
    await writeFile(
      xlsx,
      zip({
        "[Content_Types].xml": "<Types/>",
        "xl/workbook.xml":
          '<workbook xmlns:r="r"><sheets><sheet name="Preise" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml":
          '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Netto</t></is></c><c r="B1" t="inlineStr"><is><t>Brutto</t></is></c></row>' +
          '<row r="2"><c r="A2"><v>10</v></c><c r="B2"><f>A2*1.2</f><v>12</v></c></row>' +
          '<row r="3"><c r="A3"><v>20</v></c><c r="B3"><f>A3*1.2</f></c></row>' +
          '<row r="4"><c r="A4"><v>30</v></c><c r="B4"><f t="shared" si="0"/></c></row></sheetData></worksheet>',
      }),
    );
    const read = await readTable(xlsx, "xlsx", DEFAULT_FILE_LIMITS, dir);
    if (!("markdownFile" in read)) throw new Error(`refused: ${read.skipped}`);
    expect(read.gaps).toEqual([{ reason: "formulas_without_value", count: 2 }]);
    expect(await readFile(read.markdownFile, "utf8")).toContain("| 2 | 10 | 12 |");

    const ods = join(dir, "formeln.ods");
    await writeFile(
      ods,
      zip({
        mimetype: "application/vnd.oasis.opendocument.spreadsheet",
        "content.xml":
          '<office:document-content xmlns:office="o" xmlns:table="t" xmlns:text="x"><office:body><office:spreadsheet><table:table table:name="Preise">' +
          "<table:table-row><table:table-cell><text:p>Netto</text:p></table:table-cell><table:table-cell><text:p>Brutto</text:p></table:table-cell></table:table-row>" +
          '<table:table-row><table:table-cell office:value-type="float" office:value="10"><text:p>10</text:p></table:table-cell><table:table-cell table:formula="of:=[.A2]*1.2" office:value-type="float" office:value="12"><text:p>12</text:p></table:table-cell></table:table-row>' +
          '<table:table-row table:number-rows-repeated="2"><table:table-cell office:value-type="float" office:value="20"><text:p>20</text:p></table:table-cell><table:table-cell table:formula="of:=[.A3]*1.2"/></table:table-row>' +
          "</table:table></office:spreadsheet></office:body></office:document-content>",
      }),
    );
    const sheet = await readTable(ods, "ods", DEFAULT_FILE_LIMITS, dir);
    if (!("markdownFile" in sheet)) throw new Error(`refused: ${sheet.skipped}`);
    expect(sheet.gaps).toEqual([{ reason: "formulas_without_value", count: 2 }]);
  });
});

describe("IN-02: unsupported, broken and encrypted files get a status of their own", () => {
  const limits = DEFAULT_FILE_LIMITS;

  it("refuses an encrypted PDF as encrypted, not as active content or a type mismatch", async () => {
    expect(checkFile(pdf(2, "/Encrypt 9 0 R /ID [<00><00>] "), "pdf", limits)).toBe("encrypted");
    // The standard security handler may only restrict copying: copy-protected until confirmed (ADR 0534).
    expect(checkFile(pdf(2, "/Encrypt << /Filter /Standard /V 4 >> "), "pdf", limits)).toBe("copy_protected");
    // The word in a page's text is no encryption.
    expect(checkFile(Buffer.from("%PDF-1.4\n(see /Encrypt in the manual)\n%%EOF\n", "latin1"), "pdf", limits)).toBe(
      null,
    );
    const file = join(dir, "locked.pdf");
    await writeFile(file, pdf(2, "/Encrypt 9 0 R "));
    expect((await pdfScan(file)).encrypted).toBe(true);
    expect(await checkFileAt(file, "pdf", limits)).toBe("encrypted");
  });

  it("tells an Office file saved with a password from a renamed old Office file", async () => {
    expect(checkFile(ole("EncryptionInfo EncryptedPackage"), "docx", limits)).toBe("encrypted");
    expect(checkFile(ole("WordDocument"), "docx", limits)).toBe("file_type_mismatch");
    const file = join(dir, "locked.xlsx");
    await writeFile(file, ole("EncryptedPackage"));
    expect(await checkFileAt(file, "xlsx", limits)).toBe("encrypted");
    const refused = refusedFile("encrypted", "xlsx");
    expect(refused.statusCode).toBe(415);
    expect(refused.message).toMatch(/password/);
  });

  it("refuses a broken file and an unknown type without reading anything", () => {
    expect(checkFile(Buffer.from("not a pdf"), "pdf", limits)).toBe("file_type_mismatch");
    expect(checkFile(Buffer.from("PK broken"), "pptx", limits)).toBe("file_type_mismatch");
    expect(checkFile(Buffer.from("anything"), "xyz", limits)).toBe("file_type_mismatch");
  });
});

describe("IN-03: a table's rows keep their numbers in the sheet", () => {
  it("numbers rows as the sheet does, empty rows counted, and gives each passage its sheet and rows", async () => {
    const file = join(dir, "anlagen.xlsx");
    const cell = (r: number, v: string) => `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t>${v}</t></is></c></row>`;
    await writeFile(
      file,
      zip({
        "[Content_Types].xml": "<Types/>",
        "xl/workbook.xml":
          '<workbook xmlns:r="r"><sheets><sheet name="Anlagen" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${cell(1, "Anlage")}${cell(2, "Pumpe")}${cell(7, "Filter")}</sheetData></worksheet>`,
      }),
    );
    const read = await readTable(file, "xlsx", DEFAULT_FILE_LIMITS, dir);
    if (!("markdownFile" in read)) throw new Error(`refused: ${read.skipped}`);
    const md = await readFile(read.markdownFile, "utf8");
    expect(md).toContain("| 2 | Pumpe |\n| 7 | Filter |");
    // Every value stored: no gap (ADR 0529).
    expect(read.gaps).toEqual([]);
    const rows = splitMarkdown(md).filter((p) => p.heading.includes("Rows"));
    expect(rows).toEqual([
      expect.objectContaining({ heading: "Anlagen › Rows › 2–7", location: { sheet: "Anlagen", rows: [2, 7] } }),
    ]);
  });
});

/** A document of a fresh organisation's source, its file read through the intake. */
async function readThrough(name: string, file: Buffer) {
  const sql = ctx.services.sql;
  const owner = await signup(ctx.app);
  const tenant = owner.user.tenantId;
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
    values (${tenant}, ${source!.id}, ${randomUUID()}, ${`/files/${name}`}, ${name}, '1') returning id
  `;
  await mkdir(intakeDir(), { recursive: true });
  const path = join(intakeDir(), randomUUID());
  await writeFile(path, file);
  asked.length = 0;
  await queueJob(sql, { tenantId: tenant, documentId: doc!.id, path, name });
  await ctx.services.intake.idle();
  const [row] = await sql<{ status: string; statusReason: string | null; readGaps: unknown }[]>`
    select status, status_reason, read_gaps from knowledge_documents where id = ${doc!.id}
  `;
  const chunks = await sql<{ text: string; location: unknown }[]>`
    select text, location from knowledge_document_chunks where document_id = ${doc!.id} order by seq
  `;
  const view = await ctx.app.inject({
    method: "GET",
    url: `/v1/admin/knowledge/documents/${doc!.id}`,
    headers: bearer(owner.token),
  });
  return {
    ...row!,
    locations: chunks.map((c) => c.location),
    // Passages are kept encrypted (per organisation): read back as the search does.
    texts: await Promise.all(
      chunks.map((c) => ctx.services.keyring.decrypt(sql as never, tenant, "knowledge_document_chunks.text", c.text)),
    ),
    view: view.json().document,
    tenant,
    documentId: doc!.id,
  };
}

/** The document's passages as hits of the search (it is released first). */
async function hitsOf(tenantId: string, documentId: string) {
  const sql = ctx.services.sql;
  await sql`update knowledge_documents set status = 'ready' where id = ${documentId}`;
  return withTenant(sql, { tenantId }, (tx) =>
    firstPassages(tx, ctx.services.keyring, tenantId, { documentIds: [documentId], limit: 10 }),
  );
}

describe("IN-02 through the intake", () => {
  it("leaves an encrypted PDF unread with its reason, Docling never asked and nothing invented", async () => {
    const read = await readThrough("vertrag.pdf", pdf(3, "/Encrypt 9 0 R "));
    expect(asked).toEqual([]);
    expect(read).toMatchObject({ status: "skipped", statusReason: "encrypted", locations: [] });
  });

  it("says when the text recognition failed on all of a file", async () => {
    next = { status: "failure", md: "", errors: [{ module_name: "EasyOcrModel", error_message: "OCR failed" }] };
    const read = await readThrough("scan.pdf", pdf(2));
    expect(read).toMatchObject({ status: "failed", statusReason: "ocr_failed", locations: [] });
  });
});

describe("IN-03: a scan with unreadable pages is read in part, and says so", () => {
  it("keeps what was read with the run of pages, counts the pages without text and Docling's OCR error", async () => {
    next = {
      status: "partial_success",
      md: `# Prüfbericht\n\nSeite eins.${PAGE_BREAK}Seite zwei.${PAGE_BREAK}| Wert | Einheit |\n|---|---|\n| 4 | bar |`,
      errors: [{ component_type: "model", module_name: "EasyOcrModel", error_message: "page 4", page_no: 4 }],
    };
    const read = await readThrough("pruefbericht.pdf", pdf(5));
    expect(asked[0]?.md_page_break_placeholder).toEqual([PAGE_BREAK]);
    expect(read.status).toBe("pending");
    // The OCR error names its page (ADR 0529): counted with it, not again as a page without text.
    expect(read.readGaps).toEqual([
      { reason: "ocr_failed", count: 1, pages: [4] },
      { reason: "pages_without_text", count: 1 },
    ]);
    // Three parts of five pages: no passage is given a page it may not stand on (the prose, the table).
    expect(read.locations).toEqual([{ pages: [1, 5] }, { pages: [1, 5] }]);
    expect(read.view).toMatchObject({ partial: true, readGaps: read.readGaps });
    // A hit carries its place and that its document was read in part.
    const hits = await hitsOf(read.tenant, read.documentId);
    expect(hits.map((h) => [h.location, h.partial])).toEqual([
      [{ pages: [1, 5] }, true],
      [{ pages: [1, 5] }, true],
    ]);
  });

  it("gives each page's passages their page when every page gave text", async () => {
    next = { status: "success", md: `Seite eins.${PAGE_BREAK}Seite zwei.` };
    const read = await readThrough("kurz.pdf", pdf(2));
    expect(read.readGaps).toEqual([]);
    expect(read.locations).toEqual([{ pages: [1, 1] }, { pages: [2, 2] }]);
    expect(read.view).toMatchObject({ partial: false });
    const hits = await hitsOf(read.tenant, read.documentId);
    expect(hits.map((h) => [h.text, h.location, h.partial])).toEqual([
      ["Seite eins.", { pages: [1, 1] }, false],
      ["Seite zwei.", { pages: [2, 2] }, false],
    ]);
  });
});

describe("IN-05: a presentation's notes and pictures", () => {
  it("reads the speaker notes with their slide, in the order the presentation shows its slides (ADR 0529)", async () => {
    next = { status: "success", md: `Folie eins.${PAGE_BREAK}Folie zwei.\n\n<!-- image -->${PAGE_BREAK}Folie drei.` };
    // Shown as slide parts 1, 3, 2: the notes of part 2 belong to slide 3, those of part 3 to slide 2.
    const file = pptx(3, { 2: "Druck prüfen.\nVentil schließen.", 3: "Zum Schluss: Fragen." }, { order: [1, 3, 2] });
    const read = await readThrough("schulung.pptx", file);
    expect(read.locations.every((l) => [1, 2, 3].includes((l as { slide: number }).slide))).toBe(true);
    const at = (text: string) => read.locations[read.texts.findIndex((t) => t.includes(text))];
    expect(at("Ventil schließen.")).toEqual({ slide: 3 });
    expect(at("Zum Schluss: Fragen.")).toEqual({ slide: 2 });
    expect(at("Folie eins.")).toEqual({ slide: 1 });
    // Only the notes: not the slide number or the slide picture of the notes page.
    expect(read.texts.join("\n")).toContain("Speaker notes (slide 3)");
    // The placeholder picture still isn't read; the notes are.
    expect(read.readGaps).toEqual([{ reason: "pictures_unread", count: 1 }]);
    expect(read.view).toMatchObject({ partial: true });
  });

  it("counts notes it couldn't read, and puts notes after the rest when the slides don't match the parts", async () => {
    next = { status: "success", md: `Folie eins.${PAGE_BREAK}Folie drei.` };
    const read = await readThrough("kurz.pptx", pptx(3, { 3: "Notiz drei." }, { broken: [1] }));
    expect(read.locations[read.texts.findIndex((t) => t.includes("Folie eins."))]).toBeNull();
    expect(read.locations[read.texts.findIndex((t) => t.includes("Notiz drei."))]).toEqual({ slide: 3 });
    expect(read.readGaps).toEqual([{ reason: "notes_unread", count: 1 }]);
  });

  it("guesses no slide when a slide gave nothing", async () => {
    next = { status: "success", md: `Folie eins.${PAGE_BREAK}Folie drei.` };
    const read = await readThrough("kurz.pptx", pptx(3));
    expect(read.locations).toEqual([null]);
    expect(read.readGaps).toEqual([]);
  });

  it("without a picture description counts pictures that may hold knowledge, not icons or a logo on every page", async () => {
    const [icon, logo, chart] = await Promise.all([png(40, 40, 1), png(300, 120, 2), png(400, 300, 3)]);
    next = {
      status: "success",
      md: `Seite eins.\n\n${embedded(icon)}\n\n${embedded(logo)}${PAGE_BREAK}Seite zwei.\n\n${embedded(logo)}\n\n${embedded(logo)}\n\n${embedded(chart)}`,
    };
    const read = await readThrough("bericht.pdf", pdf(2));
    // Pictures are asked for embedded, so their size can be told (ADR 0529).
    expect(asked[0]?.image_export_mode).toEqual(["embedded"]);
    expect(read.readGaps).toEqual([{ reason: "pictures_unread", count: 1 }]);
    expect(read.texts.join("\n")).not.toContain("data:image");
    // Only an icon and a logo: nothing is missing.
    next = {
      status: "success",
      md: `Seite eins.\n\n${embedded(icon)}\n\n${embedded(logo)}\n\n${embedded(logo)}\n\n${embedded(logo)}`,
    };
    expect((await readThrough("brief.pdf", pdf(1))).readGaps).toEqual([]);
  });
});
