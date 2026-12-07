import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StartCourseRequest } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { personalAcademy } from "../src/commons/academy.js";
import { KitFactory } from "../src/kits/factory.js";
import { onKitOrderChanged, startKitOrder, type KitOrderEvent } from "../src/kits/order.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Courses on request from the course factory (ADR 0251): an order takes the platform's topic that
 * fits, makes the person's course from its approved blocks and gives it to them; for a subject with
 * no topic it creates one and has it designed, without what the person said about themself.
 */

let ctx: TestContext;
let factory: KitFactory;
let accountId = "";
const tag = randomBytes(3).toString("hex");
const events: KitOrderEvent[] = [];
let stop: () => void;

const body = {
  objectives: ["Einen Lagerbestand in COBOL fortschreiben"],
  explanation: "Ein Lagerbestand wird satzweise gelesen, fortgeschrieben und zurückgeschrieben.",
  examples: [],
  exercises: [],
  mistakes: [],
  questions: [
    {
      key: "read",
      kind: "choice",
      prompt: "Womit liest ein COBOL-Programm einen Satz?",
      options: ["READ", "FETCH"],
      correct: [0],
      why: "READ liest den nächsten Satz.",
    },
  ],
  flashcards: [],
  claims: [],
  sources: [],
};

const order = (title: string) =>
  StartCourseRequest.parse({
    title,
    language: "de",
    level: "beginner",
    size: "short",
    goal: "Mein geheimes Ziel im Lager meines Onkels",
    costCap: 3,
    hardCap: 6,
    approveObjectives: false,
  });

beforeAll(async () => {
  ctx = await createTestApp();
  const sql = ctx.services.sql;
  // Only this file's jobs are due.
  await sql`update kit_jobs set status = 'cancelled' where status in ('queued', 'running')`;
  accountId = (
    await sql<
      { id: string }[]
    >`insert into accounts (email, name) values (${`pro-${tag}@orders.test`}, 'Pat Pro') returning id`
  )[0]!.id;
  // A platform topic with a design, a module and one approved block.
  const [topic] = await sql<{ id: string }[]>`
    insert into kit_topics (key, title, description, language, plan) values (${`lager-cobol-${tag}`}, 'Lagerverwaltung mit COBOL', 'Bestände führen', 'de', ${sql.json({ goal: "Lagerbestände in COBOL führen" })}) returning id
  `;
  const [block] = await sql<
    { id: string }[]
  >`insert into kit_blocks (topic_id, key, title, minutes) values (${topic!.id}, 'bestand', 'Bestand fortschreiben', 30) returning id`;
  const [module] = await sql<{ id: string }[]>`
    insert into kit_modules (topic_id, key, title, goal, final_task, position) values (${topic!.id}, 'grundlagen', 'Grundlagen', 'Bestände führen', ${sql.json({ title: "Lauf", task: "Ein Lauf", tests: [] })}, 0) returning id
  `;
  await sql`insert into kit_module_blocks (module_id, block_id, position) values (${module!.id}, ${block!.id}, 0)`;
  await sql`
    insert into kit_block_versions (block_id, content_version, language, variant, status, body, body_hash, checks, approved_at)
    values (${block!.id}, 1, 'de', 'base', 'approved', ${sql.json(body)}, 'x', '{}'::jsonb, now())
  `;
  const config = loadConfig();
  factory = new KitFactory({
    sql,
    pick: () => Promise.reject(new Error("no model in this test")),
    sandbox: null,
    read: () => Promise.resolve(null),
    search: null,
    academy: () => personalAcademy(sql, config.cell),
    log: { error: () => {} },
  });
  stop = onKitOrderChanged((e) => (events.push(e), Promise.resolve()));
}, 60_000);
afterAll(async () => {
  stop();
  await ctx.close();
});

async function drain(jobId: string): Promise<{ status: string; stage: string | null; courseId: string | null }> {
  for (let i = 0; i < 20; i++) {
    const [j] = await ctx.services.sql<
      { status: string; stage: string | null; courseId: string | null }[]
    >`select status, stage, course_id from kit_jobs where id = ${jobId}`;
    if (!["queued", "running"].includes(j!.status) || !(await factory.processNext())) return j!;
  }
  throw new Error("the order didn't settle");
}

describe("courses on request from the course factory (ADR 0251)", () => {
  it("takes the topic that fits, makes the person's course from its approved blocks and gives it to them", async () => {
    const sql = ctx.services.sql;
    const jobId = await startKitOrder(sql, ctx.services.kms, {
      request: order("Lagerverwaltung in COBOL"),
      owner: { accountId },
    });
    const [job] = await sql<
      { topicTitle: string; sealed: Buffer }[]
    >`select t.title as topic_title, j.sealed_brief as sealed from kit_jobs j join kit_topics t on t.id = j.topic_id where j.id = ${jobId}`;
    expect(job!.topicTitle).toBe("Lagerverwaltung mit COBOL");
    // What the person said about themself is sealed.
    expect(job!.sealed.toString("utf8")).not.toContain("geheim");

    const done = await drain(jobId);
    expect(done).toMatchObject({ status: "done", stage: null });
    const [course] = await sql<
      { ownerAccountId: string; access: string; status: string; title: string }[]
    >`select owner_account_id, access, status, title from courses where id = ${done.courseId}`;
    expect(course).toEqual({
      ownerAccountId: accountId,
      access: "restricted",
      status: "published",
      title: "Lagerverwaltung mit COBOL",
    });
    const [enrolled] = await sql<{ n: number }[]>`
      select count(*)::int as n from course_enrollments e join users u on u.id = e.user_id where e.course_id = ${done.courseId} and u.account_id = ${accountId}
    `;
    expect(enrolled!.n).toBe(1);
    const objects = await sql<
      { type: string }[]
    >`select lo.type from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = ${done.courseId} order by lo.position`;
    expect(objects.map((o) => o.type)).toEqual(["reading", "quiz"]);
    expect(events).toContainEqual({
      jobId,
      status: "done",
      courseId: done.courseId,
      title: "Lagerverwaltung in COBOL",
    });
  });

  it("leaves a team's course as a draft of the organisation, for its trainer to check and publish (ADR 0252)", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const [topic] = await sql<{ id: string }[]>`
      insert into kit_topics (key, title, description, language, plan, tenant_id, work_path)
      values (${`lager-${tag}`}, 'Lagerverwaltung mit COBOL', '', 'de', ${sql.json({ goal: "Bestände führen" })}, ${tenantId}, 'org_internal') returning id
    `;
    const [block] = await sql<
      { id: string }[]
    >`insert into kit_blocks (topic_id, key, title, minutes) values (${topic!.id}, 'bestand', 'Bestand fortschreiben', 30) returning id`;
    const [module] = await sql<{ id: string }[]>`
      insert into kit_modules (topic_id, key, title, goal, final_task, position) values (${topic!.id}, 'grundlagen', 'Grundlagen', 'Bestände führen', ${sql.json({ title: "Lauf", task: "Ein Lauf", tests: [] })}, 0) returning id
    `;
    await sql`insert into kit_module_blocks (module_id, block_id, position) values (${module!.id}, ${block!.id}, 0)`;
    await sql`
      insert into kit_block_versions (block_id, content_version, language, variant, status, body, body_hash, checks, approved_at)
      values (${block!.id}, 1, 'de', 'base', 'approved', ${sql.json(body)}, 'x', '{}'::jsonb, now())
    `;
    const jobId = await startKitOrder(sql, ctx.services.kms, {
      request: order("Lagerverwaltung in COBOL"),
      owner: { tenantId, trainerId: owner.user.id },
    });
    const done = await drain(jobId);
    expect(done.status).toBe("done");
    const [course] = await sql<{ tenantId: string; status: string; ownerUserId: string | null; createdBy: string }[]>`
      select tenant_id, status, owner_user_id, created_by from courses where id = ${done.courseId}
    `;
    expect(course).toEqual({ tenantId, status: "draft", ownerUserId: null, createdBy: owner.user.id });
  });

  it("creates a topic for a subject without one and has it designed, without what the person said", async () => {
    const sql = ctx.services.sql;
    const jobId = await startKitOrder(sql, ctx.services.kms, {
      request: order(`Quantenkryptografie ${tag}`),
      owner: { accountId },
    });
    const [topic] = await sql<{ id: string; title: string; tenantId: string | null; workPath: string }[]>`
      select t.id, t.title, t.tenant_id, t.work_path from kit_jobs j join kit_topics t on t.id = j.topic_id where j.id = ${jobId}
    `;
    expect(topic).toMatchObject({ title: `Quantenkryptografie ${tag}`, tenantId: null, workPath: "public" });
    expect(await factory.processNext()).toBe(true);
    const [plan] = await sql<
      { id: string; stepwise: boolean; brief: { goal: string; audience: string; hours: number } }[]
    >`
      select id, stepwise, state->'brief' as brief from kit_jobs where topic_id = ${topic!.id} and kind = 'plan'
    `;
    expect(plan).toMatchObject({
      stepwise: false,
      brief: { goal: `A course on Quantenkryptografie ${tag}`, audience: "Learners at beginner level", hours: 4 },
    });
    expect(JSON.stringify(plan!.brief)).not.toContain("geheim");
    // The order waits for its design, and looks again later.
    const [o] = await sql<{ status: string; stage: string; later: boolean; jobs: string[] }[]>`
      select status, stage, run_after > now() as later, state->'order'->'jobs' as jobs from kit_jobs where id = ${jobId}
    `;
    expect(o).toEqual({ status: "queued", stage: "design", later: true, jobs: [plan!.id] });

    // A second order on the same new topic waits for that design instead of failing.
    const second = await startKitOrder(sql, ctx.services.kms, {
      request: order(`Quantenkryptografie ${tag}`),
      owner: { accountId },
    });
    const [same] = await sql<{ topicId: string }[]>`select topic_id from kit_jobs where id = ${second}`;
    expect(same!.topicId).toBe(topic!.id);
    for (let i = 0; i < 5; i++) {
      const [s] = await sql<{ later: boolean }[]>`select run_after > now() as later from kit_jobs where id = ${second}`;
      if (s!.later || !(await factory.processNext())) break;
    }
    const [w] = await sql<{ status: string; stage: string; later: boolean; jobs: string[] }[]>`
      select status, stage, run_after > now() as later, coalesce(state->'order'->'jobs', '[]'::jsonb) as jobs from kit_jobs where id = ${second}
    `;
    expect(w).toEqual({ status: "queued", stage: "design", later: true, jobs: [] });
    const plans = await sql`select 1 from kit_jobs where topic_id = ${topic!.id} and kind = 'plan'`;
    expect(plans.length).toBe(1);
  });
});
