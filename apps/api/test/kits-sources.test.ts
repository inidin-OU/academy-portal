import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateKitTopicRequest,
  SaveKitBlockRequest,
  SaveKitCompetenciesRequest,
  type AuthResponse,
} from "@academy/contracts";
import { kitJob, type JobRow } from "../src/kits/factory.js";
import { research, topicResearch, type ResearchTools } from "../src/kits/research.js";
import {
  catalogVersion,
  checkDueSources,
  claimBasis,
  pruneResearch,
  registerSources,
  scheduleScout,
  scheduleVerify,
  startKitScout,
  topicSources,
  type Inspected,
} from "../src/kits/sources.js";
import { scoutTopic } from "../src/kits/scout.js";
import { createTopic, saveBlock, saveCompetencies } from "../src/kits/store.js";
import { verifyStep } from "../src/kits/verify.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * The source register and the module catalogue (ADR 0228): a course reads only sources the register
 * lets it use; the source agent lets in what clearly may be used, with its rights and duties, and
 * keeps nothing else; approved blocks go into the catalogue with what each statement rests on; the
 * monthly check, the pruning of research and the verify jobs. The shared register is the platform's:
 * its topic is kept by the admin console and set up here through the same store functions.
 */

let ctx: TestContext;
let org: AuthResponse & { slug: string };
let topicId = "";
const tag = randomBytes(3).toString("hex");
const key = `cobol-src-${tag}`;
const WIKI = `https://wiki-${tag}.example.org/wiki/COBOL`;
const VENDOR = `https://docs-${tag}.example.com/cobol/picture`;
const BLOG = `https://blog-${tag}.example.net/cobol`;
const notes: string[] = [];
let searches = 0;

const PAGES: Record<string, { title: string; trust: string; license: string; text: string }> = {
  [WIKI]: {
    title: "COBOL",
    trust: "general",
    license: "cc_by_sa",
    text: "PIC 9 marks a digit; V marks the assumed decimal point. COBOL describes its data in the data division, level by level, and each elementary item gets a picture that says what it may hold and how wide it is.",
  },
  [VENDOR]: {
    title: "PICTURE clause",
    trust: "official",
    license: "copyrighted",
    text: "PIC 9 marks a digit in a numeric item. The picture string of an elementary item fixes its category and size; repeat factors in parentheses shorten long strings, and editing symbols shape what is printed.",
  },
  [`https://docs-${tag}.example.com/terms`]: {
    title: "Terms",
    trust: "official",
    license: "copyrighted",
    text: "You may use this documentation to train others, also commercially, if you name it as the source. ".repeat(4),
  },
  [BLOG]: { title: "My COBOL notes", trust: "general", license: "unknown", text: "PIC 9 is a digit." },
};

function reply(system: string, prompt: string): unknown {
  if (system.includes("into web searches")) return { queries: ["cobol picture clause"] };
  if (system.includes("prepare the sources for a training course"))
    return { questions: [{ question: "Which COBOL compiler versions are current?", why: "the versions module" }] };
  if (system.includes("terms of use")) {
    return prompt.includes(`docs-${tag}.example.com`)
      ? {
          allows: "yes",
          rights: "Commercial training use with attribution.",
          duties: ["Name the documentation as the source."],
          cautions: "",
        }
      : { allows: "no", rights: "", duties: [], cautions: "" };
  }
  if (system.includes("answer a research question")) {
    const url = /<page url="([^"]+)"/.exec(prompt)![1]!;
    return {
      found: true,
      answer: "PIC 9 marks a digit, V the assumed decimal point.",
      sources: [{ url, quote: "PIC 9 marks a digit" }],
    };
  }
  if (system.includes("judge a statement")) return { verdict: "supported", quote: "PIC 9 marks a digit" };
  // A summary in its own words for the encyclopedia; one that copies the vendor's words, which is dropped.
  if (system.includes("describe a web page"))
    return prompt.includes(VENDOR)
      ? {
          summary:
            "The picture string of an elementary item fixes its category and size; repeat factors in parentheses shorten long strings.",
        }
      : { summary: "An encyclopedia article on how COBOL declares data items and their formats, for beginners." };
  throw new Error(`unexpected call: ${system.slice(0, 60)}`);
}

const tools = (): ResearchTools => ({
  sql: ctx.services.sql,
  ask: <T>(
    _job: JobRow,
    _task: string,
    _avoid: unknown,
    req: { system: string; prompt: string; schema: { parse: (v: unknown) => T } },
  ) =>
    Promise.resolve({
      value: req.schema.parse(reply(req.system, req.prompt)),
      provider: "anthropic",
      model: "scripted",
    }),
  note: (_job, _stage, note) => (notes.push(note), Promise.resolve()),
  search: () => (
    (searches += 1),
    Promise.resolve({ hits: [WIKI, VENDOR, BLOG].map((url) => ({ url, title: url })), costEur: 0 })
  ),
  read: (url) => Promise.resolve(PAGES[url] ?? null),
  spend: () => Promise.resolve(),
});

async function jobRow(kind: "plan" | "verify" | "scout" = "plan", id?: string): Promise<JobRow> {
  const [row] = id
    ? [{ id }]
    : await ctx.services.sql<{ id: string }[]>`
        insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status) values (${topicId}, ${kind}, 'understand', '{}'::jsonb, 1, false, 'running') returning id
      `;
  return {
    id: row!.id,
    topicId,
    tenantId: null,
    workPath: "public",
    blockId: null,
    blockKey: null,
    versionId: null,
    kind,
    status: "running",
    stage: null,
    state: {},
    stepwise: false,
    costEur: "0",
    costCapEur: "1",
    attempts: 0,
  };
}

/** An organisation's trainer (its owner) on its course factory's routes (ADR 0245). */
const api = (method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(org.token), ...(payload ? { payload } : {}) });
const source = async (url: string) =>
  (
    await ctx.services.sql<
      {
        status: string;
        approval: string | null;
        basis: string | null;
        use: string;
        duties: string[];
        rights: string | null;
        contentHash: string | null;
      }[]
    >`
    select status, approval, basis, use, duties, rights, content_hash from kit_sources where url = ${url}
  `
  )[0];

beforeAll(async () => {
  ctx = await createTestApp();
  org = await signup(ctx.app);
  // The platform's topic: no owner, on the public path.
  const sql = ctx.services.sql;
  topicId = await createTopic(sql, CreateKitTopicRequest.parse({ key, title: "COBOL" }), null, null);
  const { competencies } = SaveKitCompetenciesRequest.parse({
    competencies: [
      {
        key: "pictures",
        title: "Pictures",
        observable: "beschreibt numerische Felder",
        level: "beginner",
        evidence: "ein Datensatz",
      },
    ],
  });
  await saveCompetencies(sql, topicId, competencies);
  await saveBlock(
    sql,
    topicId,
    "pictures",
    SaveKitBlockRequest.parse({ title: "PICTURE-Klauseln", competencies: [{ key: "pictures" }] }),
  );
});
afterAll(async () => {
  await ctx.services.sql`delete from kit_catalog where topic_key = ${key}`;
  await ctx.services.sql`delete from kit_sources where url like ${`%${tag}%`}`;
  await ctx.services.sql`delete from kit_jobs where topic_id = ${topicId}`;
  await ctx.services.sql`delete from kit_blocks where topic_id = ${topicId}`;
  await ctx.services.sql`delete from kit_topics where id = ${topicId}`;
  await ctx.close();
});

describe("the source register (ADR 0228)", () => {
  const Q1 = "Which COBOL PICTURE clause symbols define numeric fields?";

  it("lets in by licence or by the site's terms, with rights and duties, and keeps nothing it may not use", async () => {
    const [a] = await research(
      tools(),
      await jobRow(),
      "understand",
      [{ question: Q1, why: "the module on data items" }],
      "en",
    );
    expect(a!.answer).toContain("PIC 9");
    expect(a!.sources.map((s) => s.url)).toEqual([WIKI]);
    expect(searches).toBe(1);
    expect(await source(WIKI)).toMatchObject({
      status: "ok",
      approval: "check",
      basis: "licence cc_by_sa",
      use: "share_alike",
    });
    expect((await source(WIKI))!.duties).toHaveLength(2);
    expect(await source(VENDOR)).toMatchObject({
      status: "ok",
      approval: "check",
      basis: `terms https://docs-${tag}.example.com/terms`,
      use: "facts",
      rights: "Commercial training use with attribution.",
    });
    expect((await source(VENDOR))!.duties).toEqual(["Name the documentation as the source."]);
    // Its use is unclear: not in the register at all.
    expect(await source(BLOG)).toBeUndefined();
    expect(notes.some((n) => n.includes("1 left out"))).toBe(true);
    // What each offers, in the platform's own words (ADR 0244): a summary taking over the page's words isn't kept.
    const summaries = await ctx.services.sql<
      { url: string; summary: string | null }[]
    >`select url, summary from kit_sources where url = any(${[WIKI, VENDOR]}::text[]) order by url`;
    expect(Object.fromEntries(summaries.map((r) => [r.url, r.summary]))).toEqual({
      [WIKI]: "An encyclopedia article on how COBOL declares data items and their formats, for beginners.",
      [VENDOR]: null,
    });
  });

  it("answers a like question from the register, without searching", async () => {
    const [a] = await research(
      tools(),
      await jobRow(),
      "structure",
      [{ question: "How do COBOL PICTURE clause symbols describe numeric fields?", why: "the exercise" }],
      "en",
    );
    expect(a!.answer).toContain("PIC 9");
    expect(searches).toBe(1);
    expect(notes.some((n) => n.startsWith("research: answered from the source register"))).toBe(true);
  });

  it("reads the legacy notes of a claims check as a basis", () => {
    expect(claimBasis({ key: "a", passed: true, note: 'source https://x.example/a: "PIC 9"' }, {})).toEqual({
      basis: "source",
      url: "https://x.example/a",
    });
    expect(
      claimBasis({ key: "b", passed: true, note: 'source found by research: https://y.example/b ("PIC 9") — yes' }, {}),
    ).toEqual({ basis: "source", url: "https://y.example/b" });
    expect(claimBasis({ key: "c", passed: true, note: "two other providers agree" }, {})).toEqual({
      basis: "model",
      url: null,
    });
    expect(claimBasis({ key: "d", passed: false, note: "contradicted" }, {})).toBeNull();
  });

  it("puts an approved block into the catalogue with what each statement rests on", async () => {
    const body = {
      objectives: ["Describes numeric fields with PIC 9 and V"],
      explanation: "PIC 9 …",
      examples: [],
      exercises: [],
      mistakes: [],
      questions: [],
      flashcards: [],
      claims: [
        { key: "digit", sentence: "PIC 9 marks one digit.", kind: "api", sourceUrl: WIKI },
        { key: "comp", sentence: "COMP-3 stores two digits per byte.", kind: "default" },
      ],
      sources: [{ url: VENDOR, title: "PICTURE clause", license: "proprietary", use: "code" }],
    };
    const checks = {
      claims: {
        at: new Date().toISOString(),
        bodyHash: "x",
        by: null,
        passed: true,
        notes: "2 of 2 proven",
        results: [
          { key: "digit", passed: true, basis: "source", url: WIKI },
          { key: "comp", passed: true, note: "two other providers agree" },
        ],
      },
    };
    const [v] = await ctx.services.sql<{ id: string }[]>`
      insert into kit_block_versions (block_id, content_version, language, variant, status, body, body_hash, checks, approved_at)
      select id, 1, 'en', 'base', 'approved', ${ctx.services.sql.json(body)}, 'x', ${ctx.services.sql.json(checks)}, now() from kit_blocks where topic_id = ${topicId} and key = 'pictures'
      returning id
    `;
    await catalogVersion(ctx.services.sql, v!.id);
    const view = await topicSources(ctx.services.sql, topicId);
    expect(view.catalog).toHaveLength(1);
    expect(view.catalog[0]).toMatchObject({
      blockKey: "pictures",
      title: "PICTURE-Klauseln",
      teaches: "Describes numeric fields with PIC 9 and V",
      material: [{ url: VENDOR, use: "code", allows: null }],
    });
    // Its profile (ADR 0247): the competency it teaches, and how it is practised.
    expect(view.catalog[0]!.profile).toMatchObject({
      competencies: [{ key: "pictures", title: "Pictures", level: "beginner", role: "teaches" }],
      requires: [],
      practice: { examples: 0, exercises: 0, choice: 0, scenario: 0, flashcards: 0, runs: false, labLanguage: null },
    });
    expect(view.catalog[0]!.basis.map((b) => [b.claimKey, b.basis, b.url, b.sentence])).toEqual([
      ["comp", "model", null, "COMP-3 stores two digits per byte."],
      ["digit", "source", WIKI, "PIC 9 marks one digit."],
    ]);
    const wiki = view.sources.find((s) => s.url === WIKI)!;
    expect(wiki).toMatchObject({ approval: "check", statements: 1, questions: expect.arrayContaining([Q1]) });
  });

  it("checks sources monthly: a change sends what rests on it to a person, an unclear licence withdraws it, a pending one goes", async () => {
    const sql = ctx.services.sql;
    await registerSources(sql, [{ url: BLOG }]);
    expect(await source(BLOG)).toMatchObject({ status: "pending" });
    const seen: Record<string, Inspected> = {
      [WIKI]: { ok: true, title: "COBOL", trust: "general", license: "cc_by_sa", hash: "h1" },
      [VENDOR]: { ok: true, title: "PICTURE clause", trust: "official", license: "copyrighted", hash: "v1" },
      [BLOG]: { ok: true, title: "My COBOL notes", trust: "general", license: "unknown", hash: "b1" },
    };
    const due = async () => {
      await sql`update kit_sources set next_check_at = now() where url like ${`%${tag}%`}`;
      await checkDueSources(sql, (url) => Promise.resolve(seen[url] ?? { ok: false, reason: "failed" }), 50);
    };
    await due();
    expect(await source(WIKI)).toMatchObject({ status: "ok", contentHash: "h1" });
    // Let in by its site's terms: an unclear licence doesn't withdraw it.
    expect(await source(VENDOR)).toMatchObject({ status: "ok" });
    expect(await source(BLOG)).toBeUndefined();
    seen[WIKI] = { ok: true, title: "COBOL", trust: "general", license: "cc_by_sa", hash: "h2" };
    await due();
    expect(await source(WIKI)).toMatchObject({ status: "changed" });
    const basis = async () => (await topicSources(sql, topicId)).catalog[0]!.basis;
    expect((await basis()).find((b) => b.claimKey === "digit")).toMatchObject({
      status: "review",
      note: expect.stringContaining("the source changed"),
    });
    seen[WIKI] = { ok: true, title: "COBOL", trust: "general", license: "copyrighted", hash: "h2" };
    await due();
    expect(await source(WIKI)).toMatchObject({ status: "withdrawn" });
  });

  it("lets a person let a source in and take it out, as the organisation's own entry, both in its log", async () => {
    const url = `https://help-${tag}.example.org/handbook`;
    const r = await api("POST", "/v1/admin/kits/sources", { url, basis: "Our own help pages", confirm: true });
    expect(r.statusCode).toBe(200);
    expect(await source(url)).toMatchObject({ status: "ok", approval: "person", basis: "Our own help pages" });
    const [entry] = await ctx.services.sql<
      { tenantId: string | null }[]
    >`select tenant_id from kit_sources where url = ${url}`;
    expect(entry!.tenantId).toBe(org.user.tenantId);
    expect((await api("POST", "/v1/admin/kits/sources", { url, basis: "x" })).statusCode).toBe(400);
    expect((await api("POST", `/v1/admin/kits/sources/${r.json().id}/withdraw`)).statusCode).toBe(204);
    expect(await source(url)).toMatchObject({ status: "withdrawn" });
    const [logged] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log
      where tenant_id = ${org.user.tenantId} and action in ('kit.source_approved', 'kit.source_withdrawn') and details->>'target' = ${`kit_source:${r.json().id}`}
    `;
    expect(logged!.n).toBe(2);
  });

  it("looks for a source for a statement resting on a model's check, within the month's budget", async () => {
    const sql = ctx.services.sql;
    await sql`update kit_sources set status = 'ok' where url = ${WIKI}`;
    await sql`update kit_catalog_basis set next_check_at = now() where claim_key = 'comp' and entry_id in (select id from kit_catalog where topic_key = ${key})`;
    expect(await scheduleVerify(sql, 0)).toEqual([]);
    const [started] = await scheduleVerify(sql, 5);
    expect(started).toEqual(expect.any(String));
    // One verify job per topic at a time.
    expect(await scheduleVerify(sql, 5)).toEqual([]);
    const job = await jobRow("verify", started);
    expect(await verifyStep(tools(), job)).toBe("verify");
    expect(await verifyStep(tools(), job)).toBeNull();
    const [comp] = await sql<{ basis: string; sourceId: string | null; nextCheckAt: Date | null }[]>`
      select b.basis, b.source_id, b.next_check_at from kit_catalog_basis b join kit_catalog c on c.id = b.entry_id where c.topic_key = ${key} and b.claim_key = 'comp'
    `;
    expect(comp).toMatchObject({ basis: "source", sourceId: expect.any(String), nextCheckAt: null });
  });

  it("scouts a topic: what its course needs sources for, linked to what the source agent let in (ADR 0231)", async () => {
    const sql = ctx.services.sql;
    // Started by a person, as the admin console does.
    const jobId = await startKitScout(sql, topicId, 0.5, null);
    expect(await kitJob(sql, jobId)).toMatchObject({ kind: "scout", costCap: 0.5 });
    await expect(startKitScout(sql, topicId, 1, null)).rejects.toMatchObject({ statusCode: 409 });
    expect(await scheduleScout(sql, 0)).toBeNull();
    expect(await scoutTopic(tools(), await jobRow("scout", jobId))).toBeNull();
    const [linked] = await sql<{ n: number }[]>`
      select count(*)::int as n from kit_source_questions where topic_key = ${key} and stage = 'scout' and question = 'Which COBOL compiler versions are current?'
    `;
    expect(linked!.n).toBeGreaterThan(0);
    const view = await topicSources(sql, topicId);
    expect(view.scoutedAt).toEqual(expect.any(String));
  });

  it("keeps only the question and the addresses once every block is approved and no job works", async () => {
    const sql = ctx.services.sql;
    await sql`update kit_jobs set status = 'done' where topic_id = ${topicId}`;
    expect(await pruneResearch(sql)).toBeGreaterThan(0);
    const research = await topicResearch(sql, topicId);
    expect(research.length).toBeGreaterThan(0);
    for (const r of research) {
      expect(r).toMatchObject({ answer: null, pruned: true });
      for (const s of r.sources) expect(s.quote).toBe("");
    }
  });
});
