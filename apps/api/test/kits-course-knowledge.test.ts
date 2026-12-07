import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseKnowledgeAudience, DocumentMetaInput } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import type { JobRow } from "../src/kits/factory.js";
import { reuseKnowledge } from "../src/kits/knowledge-links.js";
import { research, type ResearchTools } from "../src/kits/research.js";
import { recordKitCheck } from "../src/kits/store.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { scanCourseSources } from "../src/knowledge/freshness.js";
import { resolvePerson } from "../src/knowledge/principals.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Courses of the course factory stand on the knowledge passages they were written from (ADR 0515):
 * the research keeps per job which documents and passages reached its pages, the course's lessons
 * get them as their sources, a changed document flags the lesson, and the documents' readers limit
 * who may take the course.
 */

let ctx: TestContext;
const quiet = { info() {}, warn() {}, error() {} };
const tag = randomBytes(3).toString("hex");
const key = `payroll-${tag}`;
const DOC = `https://intranet-${tag}.example.com/hr/salary-bands`;

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  const ids = (await ctx.services.sql<{ id: string }[]>`select id from kit_topics where key like ${`${key}%`}`).map(
    (t) => t.id,
  );
  for (const table of ["kit_projects", "kit_modules", "kit_blocks", "kit_jobs"])
    await ctx.services.sql`delete from ${ctx.services.sql(table)} where topic_id = any(${ids}::uuid[])`;
  await ctx.services.sql`delete from kit_topics where id = any(${ids}::uuid[])`;
  await ctx.close();
});

const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

const directories = () => {
  const config = loadConfig();
  return {
    sql: ctx.services.sql,
    redis: ctx.services.redis,
    keyring: ctx.services.keyring,
    identities: ctx.services.identities,
    cellId: config.cell.id,
    graph: config.msGraph,
    google: config.googleApis,
    log: quiet,
  };
};

/** An organisation whose salary bands only HR may read. */
async function organisation() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${tenantId}`;
  const token = `ck_${randomBytes(16).toString("hex")}`;
  const [connector] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'SharePoint', 'customer', 'academy.sharepoint', ${hashConnectorToken(token)}, ${token.slice(0, 7)}) returning id
  `;
  const [source] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${connector!.id}, 'Intranet', '{}') returning id
  `;
  const documents: DocumentMetaInput[] = [
    {
      externalId: "hr",
      path: "/Salary bands",
      title: "Salary bands",
      etag: "1",
      access: { readers: [{ kind: "group", system: "entra", id: "group-hr", name: "HR" }] },
    },
  ];
  await ctx.app.inject({
    method: "POST",
    url: `/v1/connector/sources/${source!.id}/documents`,
    headers: { authorization: `Bearer ${token}` },
    payload: { documents },
  });
  const [doc] = await ctx.services.sql<
    { id: string }[]
  >`select id from knowledge_documents where source_id = ${source!.id}`;
  await ctx.services.intake.storeMarkdown(tenantId, doc!.id, "# Salary bands\n\nBand B starts at grade 4.", "en");
  await ctx.services
    .sql`update knowledge_documents set status = 'ready', analysed_at = now() where source_id = ${source!.id}`;

  const hrPerson = await addUser(ctx.app, owner, "student");
  const outsider = await addUser(ctx.app, owner, "student");
  const [team] = await ctx.services.sql<{ id: string }[]>`
    insert into teams (tenant_id, name, source, external_id) values (${tenantId}, 'HR', 'entra', 'group-hr') returning id
  `;
  await ctx.services
    .sql`insert into team_members (tenant_id, team_id, user_id) values (${tenantId}, ${team!.id}, ${hrPerson.user.id})`;
  for (const p of [owner, hrPerson, outsider]) await resolvePerson(directories(), tenantId, p.user.id);
  return { owner, tenantId, hrPerson, outsider, documentId: doc!.id };
}

/** The organisation's internal topic with one block and a draft version of it. */
async function topicWithBlock(owner: AuthResponse) {
  const made = await call(owner.token, "POST", "/v1/admin/kits", { key, title: "Payroll" });
  expect(made.statusCode, made.body).toBe(201);
  const topicId = made.json().topic.id as string;
  await call(owner.token, "PUT", `/v1/admin/kits/${topicId}/competencies`, {
    competencies: [
      { key: "bands", title: "Bands", observable: "names the band", level: "beginner", evidence: "a band" },
    ],
  });
  await call(owner.token, "PUT", `/v1/admin/kits/${topicId}/blocks/bands`, {
    title: "Salary bands",
    competencies: [{ key: "bands" }],
  });
  const version = await call(owner.token, "POST", `/v1/admin/kits/${topicId}/blocks/bands/versions`, {
    author: { provider: "anthropic", model: "claude" },
    body: { objectives: ["Name the band of a grade"], explanation: "Band B starts at grade 4." },
  });
  expect(version.statusCode, version.body).toBe(201);
  const module = await call(owner.token, "PUT", `/v1/admin/kits/${topicId}/modules/basics`, {
    title: "Basics",
    goal: "Know the bands",
    blocks: ["bands"],
    finalTask: { title: "A band", task: "Name the band of grade 5." },
  });
  expect(module.statusCode, module.body).toBe(200);
  return { topicId, versionId: version.json().version.id as string };
}

async function jobOf(owner: AuthResponse, topicId: string, versionId: string): Promise<JobRow> {
  const [account] = await ctx.services.sql<
    { accountId: string | null }[]
  >`select account_id from users where id = ${owner.user.id}`;
  const [row] = await ctx.services.sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status, created_by, version_id)
    values (${topicId}, 'plan', 'write', '{}'::jsonb, 1, false, 'running', ${account!.accountId}, ${versionId}) returning id
  `;
  return {
    id: row!.id,
    topicId,
    tenantId: owner.user.tenantId,
    workPath: "org_internal",
    blockId: null,
    blockKey: null,
    versionId,
    kind: "plan",
    status: "running",
    stage: null,
    state: {},
    stepwise: false,
    costEur: "0",
    costCapEur: "1",
    attempts: 0,
  };
}

describe("courses of the course factory stand on their knowledge (ADR 0515)", () => {
  it("keeps what the research read, links it to the lessons, flags a change and limits who may take the course", async () => {
    const { owner, tenantId, hrPerson, outsider, documentId } = await organisation();
    const { topicId, versionId } = await topicWithBlock(owner);
    const job = await jobOf(owner, topicId, versionId);
    const [chunk] = await ctx.services.sql<
      { id: string }[]
    >`select id::text from knowledge_document_chunks where document_id = ${documentId} order by id limit 1`;
    const [doc] = await ctx.services.sql<
      { contentHash: string | null }[]
    >`select content_hash from knowledge_documents where id = ${documentId}`;

    const tools: ResearchTools = {
      sql: ctx.services.sql,
      ask: <T>(
        _job: JobRow,
        _task: string,
        _avoid: unknown,
        req: { system: string; prompt: string; schema: { parse: (v: unknown) => T } },
      ) => {
        const value = req.system.includes("answer a research question")
          ? {
              found: true,
              answer: "Band B starts at grade 4.",
              sources: [{ url: DOC, quote: "Band B starts at grade 4." }],
            }
          : { questions: [] };
        return Promise.resolve({ value: req.schema.parse(value), provider: "anthropic", model: "scripted" });
      },
      note: () => Promise.resolve(),
      search: null,
      read: () => Promise.resolve(null),
      spend: () => Promise.resolve(),
      orgKnowledge: () =>
        Promise.resolve([
          {
            url: DOC,
            title: "Salary bands",
            text: "Band B starts at grade 4.",
            document: { documentId, chunkId: chunk!.id, contentHash: doc!.contentHash },
          },
        ]),
    };
    const [a] = await research(tools, job, "write", [{ question: "Where does band B start?", why: "the block" }], "en");
    expect(a!.answer).toBe("Band B starts at grade 4.");

    // The job keeps the document it read, with the passage and the content it had.
    const kept = await ctx.services.sql<
      { documentId: string; chunkIds: string[]; contentHash: string | null; url: string }[]
    >`select document_id, chunk_ids::text[] as chunk_ids, content_hash, url from kit_job_knowledge where job_id = ${job.id}`;
    expect(kept).toEqual([{ documentId, chunkIds: [chunk!.id], contentHash: doc!.contentHash, url: DOC }]);

    // An earlier answer that serves another job brings its documents along.
    const other = await jobOf(owner, topicId, versionId);
    await reuseKnowledge(ctx.services.sql, other, job.id, [DOC]);
    expect(
      (
        await ctx.services
          .sql`select 1 from kit_job_knowledge where job_id = ${other.id} and document_id = ${documentId}`
      ).length,
    ).toBe(1);

    // Approved, the course is made: the block's lesson stands on the document.
    const passed = { by: null, passed: true, notes: "ok", results: [] };
    await recordKitCheck(ctx.services.sql, versionId, "review", {
      ...passed,
      by: { provider: "openai", model: "gpt" },
    });
    await recordKitCheck(ctx.services.sql, versionId, "originality", passed);
    const approved = await call(owner.token, "POST", `/v1/admin/kits/versions/${versionId}/approve`);
    expect(approved.statusCode, approved.body).toBe(200);
    const made = await call(owner.token, "POST", `/v1/admin/kits/${topicId}/course`);
    expect(made.statusCode, made.body).toBe(201);
    const courseId = made.json().courseId as string;
    const sources = await ctx.services.sql<
      { documentId: string; title: string; chunkIds: string[]; contentHash: string | null; lesson: string }[]
    >`
      select s.document_id, s.document_title as title, s.chunk_ids::text[] as chunk_ids, s.content_hash, lo.title as lesson
      from course_sources s join learning_objects lo on lo.id = s.learning_object_id where s.course_id = ${courseId}
    `;
    expect(sources).toEqual([
      {
        documentId,
        title: "Salary bands",
        chunkIds: [chunk!.id],
        contentHash: doc!.contentHash,
        lesson: "Salary bands",
      },
    ]);
    const [course] = await ctx.services.sql<
      { kitTopicId: string }[]
    >`select kit_topic_id from courses where id = ${courseId}`;
    expect(course!.kitTopicId).toBe(topicId);

    // Only those who may read the salary bands may take the course; the editor says so.
    const ok = async (userId: string) =>
      (await ctx.services.sql<{ ok: boolean }[]>`select course_knowledge_ok(${courseId}, ${userId}) as ok`)[0]!.ok;
    expect(await ok(hrPerson.user.id)).toBe(true);
    expect(await ok(outsider.user.id)).toBe(false);
    const audience = (
      await call(owner.token, "GET", `/v1/courses/${courseId}/knowledge-audience`)
    ).json() as CourseKnowledgeAudience;
    expect(audience.openToAll).toBe(false);
    expect(audience.documents.map((d) => d.title)).toEqual(["Salary bands"]);

    // The document changes: the lesson is flagged.
    await ctx.services.sql`update knowledge_documents set content_hash = ${`changed-${tag}`} where id = ${documentId}`;
    await scanCourseSources(ctx.services.sql);
    const alerts = await ctx.services.sql<
      { kind: string; status: string }[]
    >`select kind, status from course_source_alerts where course_id = ${courseId} and tenant_id = ${tenantId}`;
    expect(alerts).toEqual([{ kind: "changed", status: "open" }]);
  });
});
