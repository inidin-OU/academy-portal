import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateKitTopicRequest, type AuthResponse, type KitTopicSummary } from "@academy/contracts";
import type { JobRow } from "../src/kits/factory.js";
import { research, type ResearchTools } from "../src/kits/research.js";
import { createTopic, topicView } from "../src/kits/store.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Organisations in the course factory (ADR 0245): an organisation's topics are its own, under its
 * own keys, and it doesn't see the platform's; on its internal path the
 * research reads its knowledge sources first, may keep their words, and keeps its sources as its
 * own entries, never in the shared register.
 */

let ctx: TestContext;
let org: AuthResponse & { slug: string };
const tag = randomBytes(3).toString("hex");
const key = `cobol-${tag}`;
const DOC = `https://intranet-${tag}.example.com/handbook/batch`;
const WEB = `https://blog-${tag}.example.net/cobol-batch`;
const OWN = `https://intranet-${tag}.example.com/processes/release`;
const BOUGHT = `https://intranet-${tag}.example.com/norm/iso`;
const notes: string[] = [];

const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

beforeAll(async () => {
  ctx = await createTestApp();
  org = await signup(ctx.app);
}, 60_000);
afterAll(async () => {
  // In this order, as deleting a topic does: the blocks' competency links don't cascade from the competencies.
  const ids = (await ctx.services.sql<{ id: string }[]>`select id from kit_topics where key like ${`${key}%`}`).map(
    (t) => t.id,
  );
  for (const table of ["kit_projects", "kit_modules", "kit_blocks", "kit_jobs"])
    await ctx.services.sql`delete from ${ctx.services.sql(table)} where topic_id = any(${ids}::uuid[])`;
  await ctx.services.sql`delete from kit_topics where id = any(${ids}::uuid[])`;
  await ctx.services.sql`delete from kit_sources where url = any(${[DOC, WEB, OWN, BOUGHT]}::text[])`;
  await ctx.close();
});

describe("organisations in the course factory (ADR 0245)", () => {
  let platformTopic = "";
  let orgTopic = "";
  let openTopic = "";

  it("keeps an organisation's topics its own, under its own keys and work path", async () => {
    // The platform's topic, as the admin console makes it: no owner, on the public path.
    platformTopic = await createTopic(
      ctx.services.sql,
      CreateKitTopicRequest.parse({ key, title: "COBOL" }),
      null,
      null,
    );
    expect((await topicView(ctx.services.sql, platformTopic)).workPath).toBe("public");

    // The same key, the organisation's own; internal unless it asks for public.
    const own = await call(org.token, "POST", "/v1/admin/kits", { key, title: "COBOL bei uns" });
    expect(own.statusCode, own.body).toBe(201);
    orgTopic = own.json().topic.id;
    expect(own.json().topic.workPath).toBe("org_internal");
    const open = await call(org.token, "POST", "/v1/admin/kits", {
      key: `${key}-open`,
      title: "COBOL für alle",
      workPath: "org_public",
    });
    expect(open.json().topic.workPath).toBe("org_public");
    openTopic = open.json().topic.id;
    expect((await call(org.token, "POST", "/v1/admin/kits", { key, title: "Again" })).json().error).toBe(
      "kit_key_taken",
    );

    const theirs = (await call(org.token, "GET", "/v1/admin/kits")).json().topics as KitTopicSummary[];
    expect(theirs.map((t) => t.id).sort()).toEqual([orgTopic, open.json().topic.id].sort());
  });

  it("refuses what belongs to someone else as if it weren't there, for every part", async () => {
    expect((await call(org.token, "GET", `/v1/admin/kits/${platformTopic}`)).statusCode).toBe(404);
    expect((await call(org.token, "GET", `/v1/admin/kits/${platformTopic}/sources`)).statusCode).toBe(404);

    // A block and a version of the organisation's topic.
    await call(org.token, "PUT", `/v1/admin/kits/${orgTopic}/competencies`, {
      competencies: [
        {
          key: "batch",
          title: "Batch jobs",
          observable: "startet einen Batch-Lauf",
          level: "beginner",
          evidence: "ein Lauf",
        },
      ],
    });
    expect(
      (
        await call(org.token, "PUT", `/v1/admin/kits/${orgTopic}/blocks/batch`, {
          title: "Batch",
          competencies: [{ key: "batch" }],
        })
      ).statusCode,
    ).toBe(200);
    const version = await call(org.token, "POST", `/v1/admin/kits/${orgTopic}/blocks/batch/versions`, {
      author: { provider: "anthropic", model: "claude" },
      body: { objectives: ["Einen Batch-Lauf starten"], explanation: "So starten Sie bei uns einen Batch-Lauf." },
    });
    expect(version.statusCode, version.body).toBe(201);
    const versionId = version.json().version.id as string;
    expect((await call(org.token, "GET", `/v1/admin/kits/versions/${versionId}`)).statusCode).toBe(200);
  });

  it("makes a draft course from the approved blocks in the owner's catalogue (ADR 0246)", async () => {
    // A module with the block; nothing approved yet: no course.
    const module = await call(org.token, "PUT", `/v1/admin/kits/${orgTopic}/modules/basics`, {
      title: "Grundlagen",
      goal: "Batch-Läufe sicher starten",
      blocks: ["batch"],
      finalTask: { title: "Ein Lauf", task: "Starten Sie einen Lauf." },
    });
    expect(module.statusCode, module.body).toBe(200);
    expect((await call(org.token, "POST", `/v1/admin/kits/${orgTopic}/course`)).json().error).toBe(
      "kit_nothing_approved",
    );

    // Approved (an internal course needs no copy check of its own: it may quote its material).
    const [version] = await ctx.services.sql<{ id: string }[]>`
      select v.id from kit_block_versions v join kit_blocks b on b.id = v.block_id where b.topic_id = ${orgTopic} and b.key = 'batch'
    `;
    const passed = { by: null, passed: true, notes: "ok", results: [] };
    const { recordKitCheck } = await import("../src/kits/store.js");
    await recordKitCheck(ctx.services.sql, version!.id, "review", {
      ...passed,
      by: { provider: "openai", model: "gpt" },
    });
    await recordKitCheck(ctx.services.sql, version!.id, "originality", passed);
    const approved = await call(org.token, "POST", `/v1/admin/kits/versions/${version!.id}/approve`);
    expect(approved.statusCode, approved.body).toBe(200);

    const made = await call(org.token, "POST", `/v1/admin/kits/${orgTopic}/course`);
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json()).toMatchObject({ lessons: 1, skipped: [] });
    const [course] = await ctx.services.sql<
      { tenantId: string; title: string; status: string; aiGenerated: boolean }[]
    >`
      select tenant_id, title, status, ai_generated from courses where id = ${made.json().courseId}
    `;
    expect(course).toMatchObject({
      tenantId: org.user.tenantId,
      title: "COBOL bei uns",
      status: "draft",
      aiGenerated: true,
    });
    const objects = await ctx.services.sql<{ type: string; title: string; body: string | null }[]>`
      select lo.type, lo.title, lo.content->>'body' as body from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = ${made.json().courseId} order by lo.position
    `;
    expect(objects.map((o) => [o.type, o.title])).toEqual([["reading", "Batch"]]);
    expect(objects[0]!.body).toContain("Einen Batch-Lauf starten");
    expect(objects[0]!.body).toContain("So starten Sie bei uns einen Batch-Lauf.");
  });

  it("researches an internal course from the organisation's knowledge first, keeps its words and its sources as its own entries", async () => {
    const [account] = await ctx.services.sql<
      { accountId: string | null }[]
    >`select account_id from users where id = ${org.user.id}`;
    const [row] = await ctx.services.sql<{ id: string }[]>`
      insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status, created_by)
      values (${orgTopic}, 'plan', 'understand', '{}'::jsonb, 1, false, 'running', ${account!.accountId}) returning id
    `;
    const job: JobRow = {
      id: row!.id,
      topicId: orgTopic,
      tenantId: org.user.tenantId,
      workPath: "org_internal",
      blockId: null,
      blockKey: null,
      versionId: null,
      kind: "plan",
      status: "running",
      stage: null,
      state: {},
      stepwise: false,
      costEur: "0",
      costCapEur: "1",
      attempts: 0,
    };
    const asked: string[] = [];
    let searched = 0;
    const tools: ResearchTools = {
      sql: ctx.services.sql,
      ask: <T>(
        _job: JobRow,
        _task: string,
        _avoid: unknown,
        req: { system: string; prompt: string; schema: { parse: (v: unknown) => T } },
      ) => {
        asked.push(req.prompt);
        const value = req.system.includes("answer a research question")
          ? {
              found: true,
              answer: "Batch runs start from the job scheduler.",
              sources: [{ url: DOC, quote: "Batch-Läufe starten Sie im Job-Scheduler unter Planung." }],
            }
          : req.system.includes("describe a web page")
            ? { summary: "unused" }
            : { questions: [] };
        return Promise.resolve({ value: req.schema.parse(value), provider: "anthropic", model: "scripted" });
      },
      note: (_job, _stage, note) => (notes.push(note), Promise.resolve()),
      search: () => ((searched += 1), Promise.resolve({ hits: [{ url: WEB, title: "blog" }], costEur: 0 })),
      read: () => Promise.resolve(null),
      spend: () => Promise.resolve(),
      orgKnowledge: (tenantId, accountId) => {
        expect(tenantId).toBe(org.user.tenantId);
        expect(accountId).toBe(account!.accountId);
        return Promise.resolve([
          { url: DOC, title: "Betriebshandbuch", text: "Batch-Läufe starten Sie im Job-Scheduler unter Planung." },
        ]);
      },
    };
    const [a] = await research(
      tools,
      job,
      "understand",
      [{ question: "How do our batch runs start?", why: "the batch module" }],
      "de",
    );
    expect(a!.answer).toBe("Batch runs start from the job scheduler.");
    expect(a!.sources.map((s) => s.url)).toEqual([DOC]);
    expect(asked.some((p) => p.includes("Job-Scheduler"))).toBe(true);
    expect(searched).toBe(0);
    expect(notes.some((n) => n.includes("the organisation's knowledge sources"))).toBe(true);

    // Its words are kept for its own course; the source is its own entry, not the shared register's.
    const [kept] = await ctx.services.sql<
      { sources: { url: string; quote: string }[] }[]
    >`select sources from kit_research where job_id = ${job.id}`;
    expect(kept!.sources[0]).toMatchObject({
      url: DOC,
      quote: "Batch-Läufe starten Sie im Job-Scheduler unter Planung.",
    });
    const entries = await ctx.services.sql<
      { tenantId: string | null }[]
    >`select tenant_id from kit_sources where url = ${DOC}`;
    expect(entries).toEqual([{ tenantId: org.user.tenantId }]);
  });
  it("researches a public course of the organisation only from knowledge given to the topic, and may quote its own material (ADR 0402)", async () => {
    const [account] = await ctx.services.sql<
      { accountId: string | null }[]
    >`select account_id from users where id = ${org.user.id}`;
    const [row] = await ctx.services.sql<{ id: string }[]>`
      insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status, created_by)
      values (${openTopic}, 'plan', 'understand', '{}'::jsonb, 1, false, 'running', ${account!.accountId}) returning id
    `;
    const job: JobRow = {
      id: row!.id,
      topicId: openTopic,
      tenantId: org.user.tenantId,
      workPath: "org_public",
      blockId: null,
      blockKey: null,
      versionId: null,
      kind: "plan",
      status: "running",
      stage: null,
      state: {},
      stepwise: false,
      costEur: "0",
      costCapEur: "1",
      attempts: 0,
    };
    const asked: string[] = [];
    const scopes: unknown[] = [];
    let searched = 0;
    const tools: ResearchTools = {
      sql: ctx.services.sql,
      ask: <T>(
        _job: JobRow,
        _task: string,
        _avoid: unknown,
        req: { system: string; prompt: string; schema: { parse: (v: unknown) => T } },
      ) => {
        asked.push(req.prompt);
        const value = req.system.includes("answer a research question")
          ? {
              found: true,
              answer: "Releases go out on Thursdays after the four-eyes check.",
              sources: [{ url: OWN, quote: "Freigaben gehen donnerstags nach dem Vier-Augen-Check raus." }],
            }
          : { questions: [] };
        return Promise.resolve({ value: req.schema.parse(value), provider: "anthropic", model: "scripted" });
      },
      note: (_job, _stage, note) => (notes.push(note), Promise.resolve()),
      search: () => ((searched += 1), Promise.resolve({ hits: [], costEur: 0 })),
      read: () => Promise.resolve(null),
      spend: () => Promise.resolve(),
      orgKnowledge: (_tenantId, _accountId, _query, kitTopic) => {
        scopes.push(kitTopic);
        return Promise.resolve([
          {
            url: OWN,
            title: "Release-Prozess",
            text: "Freigaben gehen donnerstags nach dem Vier-Augen-Check raus.",
            origin: "own",
          },
          { url: BOUGHT, title: "Norm", text: "Eine gekaufte Norm, nur zur Auswertung.", origin: "licensed_analysis" },
        ]);
      },
    };
    const [a] = await research(
      tools,
      job,
      "understand",
      [{ question: "When do our releases go out?", why: "the release module" }],
      "de",
    );
    expect(a!.answer).toBe("Releases go out on Thursdays after the four-eyes check.");
    // Only knowledge given to this topic, nothing else of the organisation's; no web search.
    expect(scopes).toEqual([{ id: openTopic, givenOnly: true }]);
    expect(searched).toBe(0);
    // Its own material is marked: the course may quote it; the bought norm only in own words.
    expect(job.state.own).toEqual([OWN]);
    const prompt = asked.find((p) => p.includes("Vier-Augen"))!;
    expect(prompt).toMatch(/<page url="[^"]*processes\/release" title="Release-Prozess" own="yes">/);
    expect(prompt).toMatch(/<page url="[^"]*norm\/iso" title="Norm">/);
    // Both are the organisation's own entries, never the shared register's, with what they are.
    const entries = await ctx.services.sql<{ url: string; tenantId: string | null; origin: string }[]>`
      select url, tenant_id, origin from kit_sources where url = any(${[OWN, BOUGHT]}::text[]) order by url
    `;
    expect(entries).toEqual([
      { url: BOUGHT, tenantId: org.user.tenantId, origin: "licensed_analysis" },
      { url: OWN, tenantId: org.user.tenantId, origin: "own" },
    ]);
    // The answer keeps no words of them (a public course), but its source stays the organisation's.
    const [kept] = await ctx.services.sql<
      { sources: { url: string; quote: string }[] }[]
    >`select sources from kit_research where job_id = ${job.id}`;
    expect(kept!.sources[0]).toMatchObject({ url: OWN, quote: "" });
  });
});
