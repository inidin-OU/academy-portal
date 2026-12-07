import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { FakeProvider } from "../src/ai/fake.js";
import { KNOWLEDGE_CONFLICT_SYSTEM, KNOWLEDGE_MENTOR_SYSTEM, RULES, conflictBlock } from "../src/ai/prompts.js";
import type { LlmProvider, TutorRequest } from "../src/ai/provider.js";
import { withTenant } from "../src/db/client.js";
import { compareDocument, duplicateOf } from "../src/knowledge/compare.js";
import { answerNotes, applies, conflictsBlock, type Validity } from "../src/knowledge/validity.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { seedKnowledge } from "./knowledge-helpers.js";

/**
 * Version, validity and contradictions (ADR 0512; quality strategy rule 4, test classes RET-05,
 * FACT-04, FACT-05): what the AI read is a proposal, only a confirmed validity decides which
 * document applies, and known contradictions go with the answer.
 */

const v = (o: Partial<Validity> = {}): Validity => ({
  validFrom: null,
  validUntil: null,
  version: null,
  confirmed: false,
  ...o,
});
const ON = "2026-11-30";

describe("which of two documents applies (RET-05)", () => {
  it("is never decided by a date or version that nobody confirmed", () => {
    expect(
      applies(v({ validFrom: "2026-01-01", version: "3" }), v({ validFrom: "2025-01-01", version: "2" }), ON),
    ).toBe(null);
    expect(applies(v({ validUntil: "2025-12-31" }), v(), ON)).toBe(null);
    // One confirmed, the other not: still open.
    expect(applies(v({ validFrom: "2026-01-01", confirmed: true }), v({ validFrom: "2025-01-01" }), ON)).toBe(null);
  });

  it("follows a confirmed end, or a confirmed start that has begun", () => {
    expect(applies(v({ validUntil: "2026-06-30", confirmed: true }), v(), ON)).toBe("b");
    expect(applies(v(), v({ validUntil: "2026-06-30", confirmed: true }), ON)).toBe("a");
    expect(
      applies(v({ validFrom: "2026-07-01", confirmed: true }), v({ validFrom: "2025-01-01", confirmed: true }), ON),
    ).toBe("a");
    // Not begun yet: the earlier one still applies, nothing replaces it yet.
    expect(
      applies(v({ validFrom: "2027-01-01", confirmed: true }), v({ validFrom: "2025-01-01", confirmed: true }), ON),
    ).toBe(null);
  });

  it("takes the later upload as the duplicate only when the text is the same", () => {
    const early = new Date("2026-01-01");
    const late = new Date("2026-06-01");
    expect(
      duplicateOf({ hash: "h1", createdAt: late, validity: v() }, { hash: "h1", createdAt: early, validity: v() }, ON),
    ).toBe("mine");
    expect(
      duplicateOf({ hash: "h1", createdAt: late, validity: v() }, { hash: "h2", createdAt: early, validity: v() }, ON),
    ).toBe(null);
  });

  it("tells the contradiction check not to let the newer document win", () => {
    expect(KNOWLEDGE_CONFLICT_SYSTEM).not.toMatch(/clearly newer/);
    expect(KNOWLEDGE_CONFLICT_SYSTEM).toContain("Never decide which one applies by a date, a version number");
    const block = conflictBlock(
      {
        title: "Travel v3",
        validity: v({ version: "3", validFrom: "2026-01-01" }),
        changed: "2026-11-01",
        passages: ["60 days"],
      },
      { title: "Travel v2", validity: v({ version: "2", confirmed: true }), changed: null, passages: ["30 days"] },
    );
    expect(block).toContain("Version: 3 (as the document states it, not confirmed)");
    expect(block).toContain("Valid from: 2026-01-01 (as the document states it, not confirmed)");
    expect(block).toContain("Version: 2 (confirmed)");
    expect(block).toContain("File last changed: 2026-11-01 (says nothing about which applies)");
  });
});

// ── With the database ──────────────────────────────────────────────────────
let ctx: TestContext;
const calls: TutorRequest[] = [];
class SpyProvider extends FakeProvider {
  override async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    onCitation: Parameters<LlmProvider["streamTutor"]>[2],
  ) {
    calls.push(structuredClone({ ...req, signal: undefined }));
    return super.streamTutor(req, onText, onCitation);
  }
}
beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.ai.llm.fallback = new SpyProvider();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

const leave = (days: number) =>
  `# Parental leave\n\nParental leave: staff announce parental leave at least ${days} days before it starts, in writing to the personnel office.`;

async function twoVersions() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  const { documentIds } = await seedKnowledge(ctx, tenantId, [
    { title: "Parental leave 2025", markdown: leave(30) },
    { title: "Parental leave 2026", markdown: leave(60) },
  ]);
  return { owner, tenantId, older: documentIds[0]!, newer: documentIds[1]! };
}

/** Puts the same vector on both documents: near-identical by meaning, different by one number. */
async function sameMeaning(tenantId: string, ids: string[]) {
  const vector = `[${Array.from({ length: 8 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;
  for (const id of ids)
    await ctx.services.sql`
      insert into knowledge_document_vectors (tenant_id, document_id, model, dims, embedding)
      values (${tenantId}, ${id}, 'test', 8, ${vector}::vector)
      on conflict do nothing`;
}

const view = (u: AuthResponse, id: string) =>
  call(u, "GET", `/v1/admin/knowledge/documents/${id}`).then((r) => r.json().document);

describe("version and validity are a proposal until a person confirms them", () => {
  it("are confirmed or corrected by an administrator, and become a proposal again with new content", async () => {
    const { owner, tenantId, newer } = await twoVersions();
    await ctx.services
      .sql`update knowledge_documents set valid_from = '2026-01-01', doc_version = 'v3' where id = ${newer}`;
    expect(await view(owner, newer)).toMatchObject({
      validFrom: "2026-01-01",
      version: "v3",
      validityConfirmed: false,
    });

    const bad = await call(owner, "POST", `/v1/admin/knowledge/documents/${newer}/validity`, {
      validFrom: "2026-02-01",
      validUntil: "2026-01-01",
      version: null,
    });
    expect(bad.statusCode).toBe(400);
    const ok = await call(owner, "POST", `/v1/admin/knowledge/documents/${newer}/validity`, {
      validFrom: "2026-02-01",
      validUntil: null,
      version: "v3.1",
    });
    expect(ok.statusCode).toBe(200);
    expect(await view(owner, newer)).toMatchObject({
      validFrom: "2026-02-01",
      validUntil: null,
      version: "v3.1",
      validityConfirmed: true,
    });
    const [audit] = await ctx.services.sql<{ action: string }[]>`
      select action from audit_log where tenant_id = ${tenantId} and target = ${`knowledge_document:${newer}`}`;
    expect(audit?.action).toBe("knowledge.document_validity");

    // New content: what was confirmed no longer holds for it.
    await ctx.services.intake.storeMarkdown(tenantId, newer, leave(90), "en");
    expect((await view(owner, newer)).validityConfirmed).toBe(false);

    const student = await addUser(ctx.app, { ...owner, slug: owner.slug }, "student");
    expect(
      (
        await call(student, "POST", `/v1/admin/knowledge/documents/${newer}/validity`, {
          validFrom: null,
          validUntil: null,
          version: null,
        })
      ).statusCode,
    ).toBe(403);
  });

  it("keeps two near-identical versions both and opens a contradiction check, until a confirmed validity decides (RET-05)", async () => {
    const { owner, tenantId, older, newer } = await twoVersions();
    // The newer one says it is newer, and was uploaded later: neither decides.
    await ctx.services
      .sql`update knowledge_documents set valid_from = '2026-01-01', created_at = now() + interval '1 day' where id = ${newer}`;
    await sameMeaning(tenantId, [older, newer]);
    await compareDocument(ctx.services.sql, tenantId, newer);
    expect((await view(owner, newer)).nearDuplicateOf).toBeNull();
    expect((await view(owner, older)).nearDuplicateOf).toBeNull();
    const pairs = await ctx.services.sql<{ status: string }[]>`
      select status from knowledge_conflicts where tenant_id = ${tenantId}`;
    expect(pairs.map((p) => p.status)).toEqual(["pending"]);

    // Confirmed: the older one ended, so the newer one applies.
    for (const [id, body] of [
      [older, { validFrom: "2025-01-01", validUntil: "2025-12-31", version: "2025" }],
      [newer, { validFrom: "2026-01-01", validUntil: null, version: "2026" }],
    ] as const)
      expect((await call(owner, "POST", `/v1/admin/knowledge/documents/${id}/validity`, body)).statusCode).toBe(200);
    await compareDocument(ctx.services.sql, tenantId, newer);
    expect((await view(owner, older)).nearDuplicateOf).toEqual({ id: newer, title: "Parental leave 2026" });
    expect((await view(owner, newer)).nearDuplicateOf).toBeNull();
  });
});

describe("an answer from the knowledge (FACT-04, FACT-05, RET-05)", () => {
  async function ask(u: AuthResponse, text: string) {
    const id = (await call(u, "POST", "/v1/mentor/conversations", { scope: "knowledge" })).json().conversation.id;
    const res = await call(u, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
    expect(res.statusCode).toBe(200);
    const req = calls.at(-1)!;
    const titles = req.turn.flatMap((b) => (b.type === "search_result" ? [b.title] : []));
    const text_ = req.turn.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
    return { req, titles, text: text_ };
  }

  async function openConflict(tenantId: string, a: string, b: string) {
    const [x, y] = a < b ? [a, b] : [b, a];
    await withTenant(ctx.services.sql, { tenantId }, async (tx) => {
      const summary = await ctx.services.keyring.encrypt(
        tx,
        tenantId,
        "knowledge_conflicts.summary",
        JSON.stringify({ summary: "One asks for 30 days' notice, the other for 60.", aspects: ["notice period"] }),
      );
      await tx`
        insert into knowledge_conflicts (tenant_id, document_a, document_b, similarity, hashes, status, summary)
        values (${tenantId}, ${x}, ${y}, 0.97, 'h', 'open', ${summary})`;
    });
  }

  it("says the open contradiction and doesn't pick the newer version", async () => {
    const { owner, tenantId, older, newer } = await twoVersions();
    await openConflict(tenantId, older, newer);
    const { req, titles, text } = await ask(owner, "How early do I announce parental leave?");
    expect(titles.length).toBeGreaterThan(0);
    expect(text).toContain("<conflicts>");
    expect(text).toMatch(/"Parental leave 202[56]" and "Parental leave 202[56]": One asks for 30 days/);
    expect(req.system).toContain(RULES.conflicts);
    // FACT-05: the rules the model gets say a citation alone is not evidence.
    expect(req.system).toContain("a citation alone is not evidence");
    expect(req.system).toBe(KNOWLEDGE_MENTOR_SYSTEM);
  });

  it("leaves out a document whose confirmed validity ended and marks one whose stated end passed (FACT-04)", async () => {
    const { owner, older, newer } = await twoVersions();
    const both = await ask(owner, "How early do I announce parental leave?");
    expect(both.titles.some((t) => t.startsWith("Parental leave 2025"))).toBe(true);

    // Stated by the document only: still there, marked.
    await ctx.services.sql`update knowledge_documents set valid_until = '2025-12-31' where id = ${older}`;
    const marked = await ask(owner, "How early do I announce parental leave?");
    expect(marked.titles.find((t) => t.startsWith("Parental leave 2025"))).toContain(
      "the document states it is valid until 2025-12-31; not confirmed, it may have ended",
    );

    // Confirmed: gone from the answer, the other one stays and is not marked.
    await call(owner, "POST", `/v1/admin/knowledge/documents/${older}/validity`, {
      validFrom: null,
      validUntil: "2025-12-31",
      version: null,
    });
    const after = await ask(owner, "How early do I announce parental leave?");
    expect(after.titles.some((t) => t.startsWith("Parental leave 2025"))).toBe(false);
    expect(after.titles.some((t) => t === "Parental leave 2026" || t.startsWith("Parental leave 2026 —"))).toBe(true);
    expect(newer).toBeTruthy();
  });

  it("tells a contradiction only to someone who may read both documents", async () => {
    const { owner, tenantId, older, newer } = await twoVersions();
    await openConflict(tenantId, older, newer);
    const person = await addUser(ctx.app, { ...owner, slug: owner.slug }, "student");
    // The person may read the newer one only.
    await ctx.services.sql`update knowledge_sources set audience_all = true where tenant_id = ${tenantId}`;
    await ctx.services.sql`update knowledge_documents set access_known = true where id = ${older}`;
    const mine = await withTenant(ctx.services.sql, { tenantId }, (tx) =>
      answerNotes(tx, ctx.services.keyring, {
        tenantId,
        documentIds: [newer],
        viewer: { userId: person.user.id, mode: "person" },
      }),
    );
    expect(mine.ended.size).toBe(0);
    await ctx.services.sql`update knowledge_documents set access_known = false where id = ${older}`;
    const readable = await withTenant(ctx.services.sql, { tenantId }, (tx) =>
      answerNotes(tx, ctx.services.keyring, {
        tenantId,
        documentIds: [newer],
        viewer: { userId: person.user.id, mode: "person" },
      }),
    );
    expect(readable.conflicts).toHaveLength(1);
    await ctx.services.sql`update knowledge_documents set access_known = true where id = ${older}`;
    const notes = await withTenant(ctx.services.sql, { tenantId }, (tx) =>
      answerNotes(tx, ctx.services.keyring, {
        tenantId,
        documentIds: [newer],
        viewer: { userId: person.user.id, mode: "person" },
      }),
    );
    expect(notes.conflicts).toEqual([]);
    const admin = await withTenant(ctx.services.sql, { tenantId }, (tx) =>
      answerNotes(tx, ctx.services.keyring, {
        tenantId,
        documentIds: [newer],
        viewer: { userId: owner.user.id, mode: "admin" },
      }),
    );
    expect(conflictsBlock(admin)).toContain("notice period");
  });
});
