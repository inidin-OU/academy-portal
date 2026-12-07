import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { splitMarkdown } from "../src/knowledge/chunks.js";
import { intakeDir } from "../src/knowledge/intake.js";
import { queueJob } from "../src/knowledge/intake-jobs.js";
import { fileLines, textLines } from "../src/knowledge/markdown-stream.js";
import { storePassages, type StoreCheckpoint } from "../src/knowledge/passage-store.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** Durable intake jobs, passages in blocks with checkpoints, and the storage limit shown (ADR 0472). */

let ctx: TestContext;
const limits = loadConfig().knowledge.limits;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const deps = () => ({ sql: ctx.services.sql, keyring: ctx.services.keyring, limits });

async function documentOf(tenantId?: string) {
  const sql = ctx.services.sql;
  const tenant = tenantId ?? (await signup(ctx.app)).user.tenantId;
  await sql`update tenants set knowledge_sources = true where id = ${tenant}`;
  const [connector] = await sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenant}, 'Test', 'customer', 'test.seed', ${randomBytes(16).toString("hex")}, 'ck_test')
    returning id
  `;
  const [source] = await sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenant}, ${connector!.id}, 'Files', '{}') returning id
  `;
  const [doc] = await sql<{ id: string }[]>`
    insert into knowledge_documents (tenant_id, source_id, external_id, path, title, etag)
    values (${tenant}, ${source!.id}, ${randomUUID()}, '/files/kunden.md', 'kunden.md', '1') returning id
  `;
  return { tenantId: tenant, documentId: doc!.id };
}

const state = async (id: string) =>
  (
    await ctx.services.sql<
      {
        status: string;
        statusReason: string | null;
        cutPassages: number;
        cutReason: string | null;
        progress: unknown;
        storedBytes: string;
        passages: number;
        seqs: boolean;
      }[]
    >`
      select status, status_reason, cut_passages, cut_reason, progress, stored_bytes::text,
        (select count(*)::int from knowledge_document_chunks where document_id = d.id) as passages,
        (select coalesce(max(seq) + 1 = count(*), true) from knowledge_document_chunks where document_id = d.id) as seqs
      from knowledge_documents d where id = ${id}
    `
  )[0]!;

function customers(rows: number): string {
  const lines = ["# Kunden", "", "| Kunde | Anlage | Notiz |", "|---|---|---|"];
  for (let i = 1; i <= rows; i++) lines.push(`| Firma ${i} GmbH | A-${i} | Wartung im Oktober, Druck ${i % 9} bar |`);
  return lines.join("\n");
}

describe("durable intake jobs (ADR 0472)", () => {
  it("reads a file queued before a restart, and deletes it once its passages are in", async () => {
    const { tenantId, documentId } = await documentOf();
    const dir = intakeDir();
    await mkdir(dir, { recursive: true });
    const path = join(dir, randomUUID());
    await writeFile(path, customers(2_000));
    // Received by this node, which then stopped before reading it.
    await queueJob(ctx.services.sql, { tenantId, documentId, path, name: "kunden.md" });
    await ctx.services.intake.idle();
    const s = await state(documentId);
    expect(s).toMatchObject({ status: "pending", statusReason: null, cutPassages: 0, progress: null, seqs: true });
    expect(s.passages).toBe(splitMarkdown(customers(2_000)).length);
    expect(await readdir(dir)).not.toContain(path.slice(dir.length + 1));
    const [jobs] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from knowledge_intake_jobs where document_id = ${documentId}
    `;
    expect(jobs!.n).toBe(0);
  });

  it("lets a document wait for its source again when its received file is gone", async () => {
    const { tenantId, documentId } = await documentOf();
    await queueJob(ctx.services.sql, { tenantId, documentId, path: join(intakeDir(), randomUUID()), name: "x.md" });
    await ctx.services.intake.resume();
    ctx.services.intake.stop();
    expect(await state(documentId)).toMatchObject({ status: "awaiting_content", statusReason: "reader_unavailable" });
  });

  it("goes on from its checkpoint after a stop, with every passage once and the progress shown meanwhile", async () => {
    const { tenantId, documentId } = await documentOf();
    const markdown = customers(80_000);
    // Its own folder: the intake folder of this test worker is checked for leftovers elsewhere.
    const file = join(await mkdtemp(join(tmpdir(), "intake-checkpoint-")), "doc.md");
    await writeFile(file, markdown);
    let saved: StoreCheckpoint | null = null;
    let seen: unknown = null;
    const stopped = await storePassages(deps(), tenantId, documentId, (from) => fileLines(file, from), {
      total: markdown.length,
      checkpoint: async (c) => {
        saved = c;
        seen = (await state(documentId)).progress;
        throw new Error("the process stops");
      },
    }).catch((err: Error) => err.message);
    expect(stopped).toBe("the process stops");
    expect(seen).toMatchObject({ unit: "bytes", total: markdown.length });
    expect((await state(documentId)).status).toBe("processing");
    const result = await storePassages(deps(), tenantId, documentId, (from) => fileLines(file, from), {
      resume: saved,
      total: markdown.length,
    });
    expect(result).toBe("stored");
    const s = await state(documentId);
    expect(s).toMatchObject({ status: "pending", progress: null, seqs: true, cutPassages: 0 });
    expect(s.passages).toBe(splitMarkdown(markdown).length);
  });

  it("keeps what fits the organisation's storage and says how much it left out", async () => {
    const { tenantId, documentId } = await documentOf();
    await ctx.services.sql`update tenants set knowledge_max_storage_mb = 1 where id = ${tenantId}`;
    const result = await ctx.services.intake.storeMarkdown(tenantId, documentId, customers(30_000), "de");
    expect(result).toBe("stored");
    const s = await state(documentId);
    expect(s).toMatchObject({ status: "pending", cutReason: "limit_storage", seqs: true });
    expect(s.cutPassages).toBeGreaterThan(0);
    expect(s.passages + s.cutPassages).toBe(splitMarkdown(customers(30_000)).length);
    expect(Number(s.storedBytes)).toBeLessThanOrEqual(1024 * 1024);
    // The storage is full: a second document keeps nothing and is asked for again later.
    const second = await documentOf(tenantId);
    expect(await ctx.services.intake.storeMarkdown(tenantId, second.documentId, customers(50), "de")).toBe("empty");
    expect(await state(second.documentId)).toMatchObject({ status: "skipped", statusReason: "limit_storage" });
  });

  it("lets a newer intake of the same document take over; the older one stops", async () => {
    const { tenantId, documentId } = await documentOf();
    const older = customers(80_000);
    const newer = "# Kunden\n\nNeue Fassung.";
    const result = await storePassages(deps(), tenantId, documentId, () => textLines(older), {
      checkpoint: async () => {
        // While the older reading is in its first blocks, the document's new content arrives.
        expect(await ctx.services.intake.storeMarkdown(tenantId, documentId, newer, "de")).toBe("stored");
      },
    });
    expect(result).toBe("superseded");
    const s = await state(documentId);
    expect(s).toMatchObject({ status: "pending", passages: 1, seqs: true });
  });
});
