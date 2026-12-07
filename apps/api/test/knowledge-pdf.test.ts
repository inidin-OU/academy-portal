import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { deadlineFor, type Docling } from "../src/knowledge/docling.js";
import { DEFAULT_FILE_LIMITS, forgetFileLimits } from "../src/knowledge/file-check.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { queueJob } from "../src/knowledge/intake-jobs.js";
import { pdfInBatches, type PdfCheckpoint } from "../src/knowledge/pdf-batches.js";
import { pdfPageCount } from "../src/knowledge/pdf-pages.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** Long PDFs in batches of pages, Docling's deadline by size (ADR 0474). */

let dir: string;
let ctx: TestContext;
let docling: Server;
const asked: { range: number[]; timeout: string | null }[] = [];

/** docling-serve stand-in: each call reads as the pages it was asked for. */
function fakeDocling(): Promise<string> {
  let last = "";
  docling = createServer((req, res) => {
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "POST" && req.url === "/v1/convert/file/async") {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString("latin1")));
      req.on("end", () => {
        const field = (name: string) =>
          [...body.matchAll(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`, "g"))].map((m) => m[1]!);
        const range = field("page_range").map(Number);
        asked.push({ range, timeout: field("document_timeout")[0] ?? null });
        last = range.length
          ? `## Seiten ${range[0]}–${range[1]}\n\nInhalt der Seiten ${range[0]} bis ${range[1]}.`
          : "# Ganz";
        json({ task_id: "t1", task_status: "pending" });
      });
      return;
    }
    if (req.url === "/v1/status/poll/t1") return json({ task_id: "t1", task_status: "success" });
    if (req.url === "/v1/result/t1") return json({ status: "success", document: { md_content: last } });
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    docling.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(docling.address() as AddressInfo).port}`)),
  );
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "knowledge-pdf-"));
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, doclingUrl: await fakeDocling() } });
});
afterAll(async () => {
  await ctx.close();
  docling.close();
  await rm(dir, { recursive: true, force: true });
});

/** A PDF's skeleton with a page tree of `pages` pages (enough for the checks and the counting). */
function pdf(pages: number): Buffer {
  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj`,
    `2 0 obj\n<< /Type /Pages /Count ${pages} /Kids [] >>\nendobj`,
  ];
  for (let i = 0; i < pages; i++) objects.push(`${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj`);
  return Buffer.from(`%PDF-1.7\n${objects.join("\n")}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`, "latin1");
}

describe("counting a PDF's pages", () => {
  it("reads the page tree, page objects, and the page tree inside a compressed object stream", async () => {
    const plain = join(dir, "plain.pdf");
    await writeFile(plain, pdf(120));
    expect(await pdfPageCount(plain)).toBe(120);
    const packed = deflateSync(Buffer.from("2 0 << /Type /Pages /Count 77 /Kids [] >>", "latin1"));
    const objstm = join(dir, "objstm.pdf");
    await writeFile(
      objstm,
      Buffer.concat([
        Buffer.from(
          `%PDF-1.7\n5 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`,
          "latin1",
        ),
        packed,
        Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1"),
      ]),
    );
    expect(await pdfPageCount(objstm)).toBe(77);
    const none = join(dir, "none.pdf");
    await writeFile(none, "%PDF-1.4\n%%EOF\n");
    expect(await pdfPageCount(none)).toBeNull();
  });

  it("gives Docling a deadline by the file's size", () => {
    expect(deadlineFor(10 * 1048576)).toBe(15 * 60_000);
    expect(deadlineFor(1024 * 1048576)).toBe(1024 * 20_000);
    expect(deadlineFor(10 * 1024 * 1048576)).toBe(6 * 3600_000);
  });
});

describe("a long PDF in batches (ADR 0474)", () => {
  it("goes on after a stop from the batch it had reached, nothing twice", async () => {
    const path = join(dir, "long.pdf");
    await writeFile(path, pdf(130));
    const ranges: number[][] = [];
    let fail = true;
    const stub = {
      hasLarge: false,
      async read(_file: unknown, _name: string, opts: { pageRange?: [number, number] }) {
        const [from, to] = opts.pageRange!;
        if (from === 51 && fail) {
          fail = false;
          throw new Error("Docling stopped");
        }
        ranges.push([from, to]);
        return { markdown: `Seiten ${from}–${to}`, gaps: [] };
      },
    } as unknown as Docling;
    let saved: PdfCheckpoint | null = null;
    const onBatch = async (at: PdfCheckpoint) => {
      saved = at;
    };
    await expect(pdfInBatches(stub, { path, name: "long.pdf" }, DEFAULT_FILE_LIMITS, { onBatch })).rejects.toThrow();
    // A half-written batch after the checkpoint goes again.
    // One part for a batch of pages: the batch's pages as one run (ADR 0511).
    const run = (a: number, b: number) => `<!-- academy:loc {"pages":[${a},${b}]} -->\n\nSeiten ${a}–${b}\n\n`;
    await writeFile(`${path}.md`, `${run(1, 50)}HALF`, { flag: "w" });
    const done = await pdfInBatches(stub, { path, name: "long.pdf" }, DEFAULT_FILE_LIMITS, { resume: saved, onBatch });
    expect(ranges).toEqual([
      [1, 50],
      [51, 100],
      [101, 130],
    ]);
    expect(done?.cut).toBeNull();
    // The pages that gave no part of their own are counted, across the stop too.
    expect(done?.gaps).toEqual([{ reason: "pages_without_text", count: 49 + 49 + 29 }]);
    expect(await readFile(`${path}.md`, "utf8")).toBe(`${run(1, 50)}${run(51, 100)}${run(101, 130)}`);
  });

  it("describes a picture on every batch's pages once for the whole document (ADR 0541)", async () => {
    const path = join(dir, "logo.pdf");
    await writeFile(path, pdf(130));
    const logo = await sharp({ create: { width: 200, height: 120, channels: 3, background: "#204060" } })
      .png()
      .toBuffer();
    const stub = {
      hasLarge: false,
      async read(_file: unknown, _name: string, opts: { pageRange?: [number, number] }) {
        const [from, to] = opts.pageRange!;
        return {
          markdown: `![](data:image/png;base64,${logo.toString("base64")})

Seiten ${from}–${to}`,
          gaps: [],
        };
      },
    } as unknown as Docling;
    let calls = 0;
    const describer = async () => {
      calls++;
      return { kind: "diagram" as const, description: "The company's process in three steps.", text: "" };
    };
    const done = await pdfInBatches(stub, { path, name: "logo.pdf" }, DEFAULT_FILE_LIMITS, {
      describe: { tenantId: randomUUID(), describer, context: "logo.pdf" },
    });
    expect(calls).toBe(1);
    const text = await readFile(done!.markdownFile, "utf8");
    expect(text.match(/Picture \(diagram\)/g)).toHaveLength(3);
  });

  it("reads a document's PDF in page ranges through the intake, the pages past the most counted", async () => {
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
      values (${tenant}, ${source!.id}, ${randomUUID()}, '/files/handbuch.pdf', 'handbuch.pdf', '1') returning id
    `;
    await sql`
      insert into platform_settings (key, value) values ('knowledgeFiles', ${sql.json({ maxPdfPages: 100 })})
      on conflict (key) do update set value = excluded.value
    `;
    forgetFileLimits();
    asked.length = 0;
    try {
      await mkdir(intakeDir(), { recursive: true });
      const path = join(intakeDir(), randomUUID());
      await writeFile(path, pdf(120));
      await queueJob(sql, { tenantId: tenant, documentId: doc!.id, path, name: "handbuch.pdf" });
      await ctx.services.intake.idle();
      expect(asked.map((a) => a.range)).toEqual([
        [1, 50],
        [51, 100],
      ]);
      expect(asked.every((a) => Number(a.timeout) > 0)).toBe(true);
      const [d] = await sql<{ status: string; cutPassages: number; cutReason: string | null; progress: unknown }[]>`
        select status, cut_passages, cut_reason, progress from knowledge_documents where id = ${doc!.id}
      `;
      expect(d).toEqual({ status: "pending", cutPassages: 20, cutReason: "limit_pages", progress: null });
      const headings = await sql<{ heading: string }[]>`
        select heading from knowledge_document_chunks where document_id = ${doc!.id} order by seq
      `;
      expect(headings.map((h) => h.heading)).toEqual(["Seiten 1–50", "Seiten 51–100"]);
    } finally {
      await sql`delete from platform_settings where key = 'knowledgeFiles'`;
      forgetFileLimits();
    }
  });
});
