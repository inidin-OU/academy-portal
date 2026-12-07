import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compareDocument } from "../src/knowledge/compare.js";
import { withTenant } from "../src/db/client.js";
import { KnowledgeEmbedder } from "../src/knowledge/embed.js";
import { fullTextCandidates, fullTextQuery } from "../src/knowledge/search.js";
import { KnowledgeJobRunner } from "../src/knowledge/topics.js";
import { VectorStore } from "../src/knowledge/vectors.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { fakeEmbeddings, seedKnowledge } from "./knowledge-helpers.js";

let ctx: TestContext;
const embeddings = fakeEmbeddings();
let embeddingsUrl: string;
const quiet = { error() {}, warn() {} };

beforeAll(async () => {
  embeddingsUrl = await embeddings.start();
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
  embeddings.close();
});

const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

const embedder = (vectors = ctx.services.vectors) =>
  new KnowledgeEmbedder({
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    gateway: ctx.services.ai,
    vectors,
    embeddings: ctx.services.embeddings,
    log: quiet,
    onEmbedded: (tenantId, documentId) => compareDocument(ctx.services.sql, tenantId, documentId),
  });
/** Drains only this fixture's jobs and reports a fixture loop explicitly. */
const drain = async (tenantId: string, worker: KnowledgeEmbedder | KnowledgeJobRunner = embedder()) => {
  for (let i = 0; i < 50; i++) if (!(await worker.processNext(tenantId))) return;
  throw new Error("the fixture still has due knowledge jobs after 50 steps");
};

const docs = [
  {
    title: "Travel policy",
    markdown: "# Travel\n\nBook trains for business travel.\n\n## Expenses\n\nKeep receipts for expenses.",
  },
  { title: "Onboarding", markdown: "# Welcome\n\nYour first week: meet the team and set up your laptop." },
];

describe("embeddings per organisation", () => {
  it("are checked against the server before they are saved", async () => {
    const owner = await signup(ctx.app);
    const wrong = await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", {
      endpoint: embeddingsUrl,
      apiKey: "wrong-key-123",
      model: "test-embed",
    });
    expect(wrong.json().error).toBe("integration_key_invalid");
    const saved = await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", {
      endpoint: embeddingsUrl,
      apiKey: "emb-key-123",
      model: "test-embed",
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().integration).toMatchObject({
      provider: "embeddings",
      connected: true,
      model: "test-embed",
      accountName: `${new URL(embeddingsUrl).host} · 64`,
    });
    // OpenAI needs a key.
    expect(
      (await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", { model: "text-embedding-3-small" })).json()
        .error,
    ).toBe("validation_failed");
  });

  it("embed analysed passages, again for a new model or new content, and record their use", async () => {
    expect(await ctx.services.vectors.available()).toBe(true);
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { documentIds } = await seedKnowledge(ctx, tenantId, docs);
    // Without embeddings settings nothing is embedded.
    await drain(tenantId);
    const [none] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from knowledge_chunk_vectors where tenant_id = ${tenantId}`;
    expect(none!.n).toBe(0);

    await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", {
      endpoint: embeddingsUrl,
      apiKey: "emb-key-123",
      model: "test-embed",
    });
    await drain(tenantId);
    const vectors = await ctx.services.sql<
      { model: string; dims: number }[]
    >`select model, dims from knowledge_chunk_vectors where tenant_id = ${tenantId}`;
    const [chunks] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from knowledge_document_chunks where tenant_id = ${tenantId}`;
    expect(vectors).toHaveLength(chunks!.n);
    expect(vectors.every((v) => v.model === "test-embed" && v.dims === 64)).toBe(true);
    const [docVectors] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from knowledge_document_vectors where tenant_id = ${tenantId}`;
    expect(docVectors!.n).toBe(2);
    const [usage] = await ctx.services.sql<{ provider: string; inputTokens: number }[]>`
      select provider, input_tokens from ai_usage where tenant_id = ${tenantId} and feature = 'knowledge_embedding' limit 1
    `;
    expect(usage!.provider).toBe(`embeddings:${new URL(embeddingsUrl).host}`);
    expect(usage!.inputTokens).toBeGreaterThan(0);

    // Another model: everything again.
    await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", {
      endpoint: embeddingsUrl,
      apiKey: "emb-key-123",
      model: "test-embed-2",
    });
    await drain(tenantId);
    const models = await ctx.services.sql<
      { model: string }[]
    >`select distinct model from knowledge_chunk_vectors where tenant_id = ${tenantId}`;
    expect(models.map((m) => m.model)).toEqual(["test-embed-2"]);

    // New content: its passages are new, and embedded again.
    await ctx.services.intake.storeMarkdown(tenantId, documentIds[1]!, "# Welcome\n\nA new first week.", "en");
    await ctx.services.sql`update knowledge_documents set status = 'ready' where id = ${documentIds[1]!}`;
    const [reset] = await ctx.services.sql<
      { embeddedModel: string | null }[]
    >`select embedded_model from knowledge_documents where id = ${documentIds[1]!}`;
    expect(reset!.embeddedModel).toBeNull();
    await drain(tenantId);
    const [again] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from knowledge_chunk_vectors v join knowledge_document_chunks c on c.id = v.chunk_id where c.document_id = ${documentIds[1]!}
    `;
    expect(again!.n).toBeGreaterThan(0);
  });

  it("stay off when vectors are switched off", async () => {
    const off = new VectorStore(ctx.services.sql, false);
    expect(await off.available()).toBe(false);
    expect(await embedder(off).processNext()).toBe(false);
  });
});

/** A confirmed topic over the given documents. */
const fileUnder = async (tenantId: string, name: string, documentIds: string[]) => {
  const [topic] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_topics (tenant_id, name, status) values (${tenantId}, ${name}, 'confirmed') returning id
  `;
  for (const documentId of documentIds) {
    await ctx.services
      .sql`insert into knowledge_document_topics (tenant_id, document_id, topic_id) values (${tenantId}, ${documentId}, ${topic!.id})`;
  }
  return topic!.id;
};

const meals = (amount: number, where: string) =>
  `# Meals\n\nMeal allowance on business trips: staff claim up to ${amount} euros per day for meals and ${where}.`;

describe("searching the organisation's knowledge", () => {
  it("keeps to one source when asked, names each hit's source, and shows a document's passages in full (test of 27.11.)", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const rows = Array.from(
      { length: 30 },
      (_, i) => `| L${String(i + 1).padStart(2, "0")} | Schritt ${i + 1} | Lernplan |`,
    );
    const old = await seedKnowledge(ctx, tenantId, [{ title: "Upload plan", markdown: "# Lernplan\n\nLernplan alt." }]);
    const fresh = await seedKnowledge(ctx, tenantId, [
      { title: "SharePoint plan", markdown: `# Lernplan\n\n| Nr | Schritt | Art |\n|---|---|---|\n${rows.join("\n")}` },
      { title: "Waiting", markdown: "# Lernplan\n\nNoch nicht analysiert.", status: "pending" },
    ]);
    const all = (await call(owner.token, "GET", "/v1/knowledge/search?q=Lernplan&limit=50")).json();
    expect(new Set(all.hits.map((h: { sourceId: string }) => h.sourceId))).toEqual(
      new Set([old.sourceId, fresh.sourceId]),
    );
    const one = (
      await call(owner.token, "GET", `/v1/knowledge/search?q=Lernplan&limit=50&source=${fresh.sourceId}`)
    ).json();
    expect(one.hits.length).toBeGreaterThan(0);
    expect(one.hits.every((h: { sourceId: string; sourceName: string }) => h.sourceId === fresh.sourceId)).toBe(true);
    expect(one.hits[0].sourceName).toBe("Handbook");

    // Every passage of the document, in full and in order: the last row of the table is there.
    const page = await call(owner.token, "GET", `/v1/admin/knowledge/documents/${fresh.documentIds[0]}/passages`);
    expect(page.statusCode).toBe(200);
    const body = page.json();
    expect(body).toMatchObject({ page: 1, total: body.passages.length });
    expect(body.passages.map((p: { text: string }) => p.text).join("\n")).toContain("L30");
    expect(body.passages.map((p: { seq: number }) => p.seq)).toEqual(body.passages.map((_: unknown, i: number) => i));
    const [read] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where tenant_id = ${tenantId} and action = 'knowledge.passages_read'
    `;
    expect(read!.n).toBe(1);
    // Not before its analysis: raw passages may still hold the names it removes.
    const waiting = await call(owner.token, "GET", `/v1/admin/knowledge/documents/${fresh.documentIds[1]}/passages`);
    expect(waiting.json().error).toBe("passages_not_ready");
  });

  it("fuses full text and vectors over ready documents, for trainers only", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await seedKnowledge(ctx, tenantId, [
      ...docs,
      { title: "Draft expenses", markdown: "# Expenses\n\nReceipts for expenses, still a draft.", status: "review" },
    ]);

    // Without embeddings: words only.
    const text = await call(owner.token, "GET", "/v1/knowledge/search?q=receipts%20expenses");
    expect(text.statusCode).toBe(200);
    expect(text.json().mode).toBe("text");
    expect(text.json().hits.map((h: { title: string }) => h.title)).toEqual(["Travel policy"]);
    expect(text.json().hits[0]).toMatchObject({
      matchedBy: "text",
      link: expect.stringContaining("files.example.com"),
    });
    expect(text.json().hits[0].text).toContain("Keep receipts");

    await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", {
      endpoint: embeddingsUrl,
      apiKey: "emb-key-123",
      model: "test-embed",
    });
    await drain(tenantId);
    const hybrid = (await call(owner.token, "GET", "/v1/knowledge/search?q=receipts%20expenses")).json();
    expect(hybrid.mode).toBe("hybrid");
    expect(hybrid.hits[0]).toMatchObject({ title: "Travel policy", matchedBy: "both" });
    // The draft under review is never found; words that aren't in any passage still find the closest by meaning.
    expect(hybrid.hits.some((h: { title: string }) => h.title === "Draft expenses")).toBe(false);
    const meaning = (await call(owner.token, "GET", "/v1/knowledge/search?q=laptop%20team%20zzzz")).json();
    expect(meaning.hits[0]).toMatchObject({ title: "Onboarding" });

    const student = await addUser(ctx.app, { ...owner, slug: owner.slug }, "student");
    expect((await call(student.token, "GET", "/v1/knowledge/search?q=receipts")).statusCode).toBe(403);
    // Organisations without knowledge sources: none to search.
    const other = await signup(ctx.app);
    expect((await call(other.token, "GET", "/v1/knowledge/search?q=receipts")).statusCode).toBe(409);
  });

  it("finds passages of each language in one search, its query built once per language for the index", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { documentIds } = await seedKnowledge(ctx, tenantId, [
      { title: "Travel policy", markdown: "# Expenses\n\nKeep receipts for expenses." },
      { title: "Mitarbeiterhandbuch", markdown: "# Reisen\n\nReisekosten werden erstattet.", language: "de" },
    ]);
    const found = (await call(owner.token, "GET", "/v1/knowledge/search?q=receipt%20Reisekosten")).json();
    expect(found.hits.map((h: { title: string }) => h.title).sort()).toEqual(["Mitarbeiterhandbuch", "Travel policy"]);
    // The passages are searched with one constant query, which the GIN index on tsv can serve; it was
    // built per passage from its language, which no index can, and read every passage.
    const plan = await withTenant(ctx.services.sql, { tenantId }, async (tx) => {
      const tsquery = await fullTextQuery(tx, "Reisekosten");
      expect(tsquery).toContain("'reisekost'");
      return tx<{ "QUERY PLAN": string }[]>`explain ${fullTextCandidates(tx, tsquery!, documentIds)}`;
    });
    const text = plan.map((r) => r["QUERY PLAN"]).join("\n");
    expect(text).toContain("tsv @@ '''reisekost''");
    expect(text).not.toContain("plainto_tsquery");
  });

  it("marks the later of two near-identical documents, whichever is embedded first", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { documentIds } = await seedKnowledge(ctx, tenantId, [
      { title: "Meals", markdown: meals(30, "keep every receipt for the travel office") },
      { title: "Meals (copy)", markdown: meals(30, "keep every receipt for the travel office") },
      docs[1]!,
    ]);
    await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", {
      endpoint: embeddingsUrl,
      apiKey: "emb-key-123",
      model: "test-embed",
    });
    // The copy first: the original, embedded after it, marks it.
    await ctx.services
      .sql`update knowledge_documents set embed_locked_until = now() + interval '1 hour' where id = ${documentIds[0]!}`;
    await drain(tenantId);
    await ctx.services.sql`update knowledge_documents set embed_locked_until = null where id = ${documentIds[0]!}`;
    await drain(tenantId);
    const view = (id: string) =>
      call(owner.token, "GET", `/v1/admin/knowledge/documents/${id}`).then((r) => r.json().document);
    expect((await view(documentIds[1]!)).nearDuplicateOf).toEqual({ id: documentIds[0], title: "Meals" });
    expect((await view(documentIds[0]!)).nearDuplicateOf).toBeNull();
    expect((await view(documentIds[2]!)).nearDuplicateOf).toBeNull();
  });

  it("finds contradictions between related documents on a topic, for administrators to settle", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { documentIds } = await seedKnowledge(ctx, tenantId, [
      { title: "Travel guide", markdown: meals(30, "keep every receipt for the travel office") },
      { title: "Finance handbook", markdown: meals(45, "upload every receipt to the finance portal") },
      docs[1]!,
    ]);
    const topicId = await fileUnder(tenantId, "Travel", documentIds.slice(0, 2));
    await call(owner.token, "PUT", "/v1/admin/integrations/embeddings", {
      endpoint: embeddingsUrl,
      apiKey: "emb-key-123",
      model: "test-embed",
    });
    await drain(tenantId);
    const [pair] = await ctx.services.sql<
      { status: string; similarity: number }[]
    >`select status, similarity from knowledge_conflicts where tenant_id = ${tenantId}`;
    expect(pair).toMatchObject({ status: "pending" });
    expect(pair!.similarity).toBeGreaterThanOrEqual(0.8);
    expect(pair!.similarity).toBeLessThan(0.95);

    const jobs = new KnowledgeJobRunner({
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      gateway: ctx.services.ai,
      log: quiet,
    });
    expect(await jobs.processNext(randomUUID())).toBe(false);
    await drain(tenantId, jobs);
    const open = (await call(owner.token, "GET", "/v1/admin/knowledge/conflicts")).json().conflicts;
    expect(open).toHaveLength(1);
    expect(open[0].documents.map((d: { title: string }) => d.title).sort()).toEqual([
      "Finance handbook",
      "Travel guide",
    ]);
    expect(open[0].aspects[0]).toMatch(/30.*45|45.*30/);
    // Sealed at rest.
    const [stored] = await ctx.services.sql<
      { summary: string }[]
    >`select summary from knowledge_conflicts where id = ${open[0].id}`;
    expect(stored!.summary).not.toContain("numbers");

    const map = (await call(owner.token, "GET", "/v1/admin/knowledge/map")).json();
    expect(map.topics.find((t: { id: string }) => t.id === topicId).conflicts).toBe(1);

    expect(
      (await call(owner.token, "POST", `/v1/admin/knowledge/conflicts/${open[0].id}`, { status: "dismissed" })).json()
        .status,
    ).toBe("dismissed");
    expect((await call(owner.token, "GET", "/v1/admin/knowledge/conflicts")).json().conflicts).toHaveLength(0);
    expect(
      (await call(owner.token, "GET", "/v1/admin/knowledge/conflicts?status=dismissed")).json().conflicts,
    ).toHaveLength(1);

    // A new version is compared again.
    await ctx.services.intake.storeMarkdown(
      tenantId,
      documentIds[1]!,
      meals(30, "upload every receipt to the finance portal"),
      "en",
    );
    await ctx.services.sql`update knowledge_documents set status = 'ready' where id = ${documentIds[1]!}`;
    await drain(tenantId);
    await drain(tenantId, jobs);
    const [after] = await ctx.services.sql<
      { status: string }[]
    >`select status from knowledge_conflicts where id = ${open[0].id}`;
    expect(after!.status).toBe("none");

    const student = await addUser(ctx.app, { ...owner, slug: owner.slug }, "student");
    expect((await call(student.token, "GET", "/v1/admin/knowledge/conflicts")).statusCode).toBe(403);
  });
});
