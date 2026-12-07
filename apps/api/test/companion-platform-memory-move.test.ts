import { createPublicAiTestApp } from "./public-fixtures.js";
// The move of free learners' per-organisation companion memories into the platform's (migration 0399, ADR 0352)
// and the companion's workers while it runs (ADR 0357). One part of the companion-platform-memory tests.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  type AuthResponse,
  type CompanionMemoryView,
  type CompanionNotice,
  type MentorStreamEvent,
} from "@academy/contracts";
import { addUser, bearer, platformAccountSession, publishOrganisation, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { reindexCourse } from "../src/ai/knowledge.js";
import { mergeIntoPlatformMemory, mergeOne } from "../src/companion/merge.js";
import { mergeLock } from "../src/companion/merge-lock.js";
import { companionRecord } from "../src/companion/home.js";
import { runRadar } from "../src/companion/radar.js";
import { CompanionJobs } from "../src/companion/memory.js";
import { personalAcademy } from "../src/commons/academy.js";

/**
 * A free learner's memories at organisations move into the platform's one memory (ADR 0352): merged once,
 * keeping both where they clash, and the companion's workers wait for the move or go with the data. The
 * memory itself is tested in companion-platform-memory.test.ts.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicAiTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (
  who: { token: string },
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) => ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
const events = (body: string): MentorStreamEvent[] =>
  body
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent);
const memory = async (who: AuthResponse) =>
  (await call(who, "GET", "/v1/companion/memory")).json() as CompanionMemoryView;
const conversations = async (who: AuthResponse) =>
  ((await call(who, "GET", "/v1/mentor/conversations")).json().conversations as { id: string }[]).map((c) => c.id);
const academy = () => personalAcademy(ctx.services.sql, ctx.config.cell);
const quiet = { info: () => undefined, warn: () => undefined };

async function say(who: AuthResponse, text: string, payload: object = {}) {
  const created = await call(who, "POST", "/v1/mentor/conversations", payload);
  expect(created.statusCode, created.body).toBe(201);
  const id = created.json().conversation.id as string;
  const res = await call(who, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
  expect(res.statusCode, res.body).toBe(200);
  const all = events(res.body);
  expect(
    all.some((e) => e.type === "done"),
    res.body,
  ).toBe(true);
  return { id, all };
}

/** An organisation with a published course about Services, indexed for the companion. */
async function organisation() {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const course = (
    await call(owner, "POST", "/v1/courses", { title: "Kubernetes Networking", summary: "Pods, Services and Ingress." })
  ).json().course;
  const m = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Basics" })).json().module;
  await call(owner, "POST", `/v1/modules/${m.id}/learning-objects`, {
    type: "reading",
    title: "Services explained",
    skillTags: ["k8s.services"],
    content: {
      body: "A Service gives a set of pods a stable virtual IP. ClusterIP services are only reachable inside the cluster.",
    },
  });
  expect((await call(owner, "POST", `/v1/courses/${course.id}/publish`)).statusCode).toBe(200);
  await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
  return { owner, tenantId: owner.user.tenantId, courseId: course.id as string };
}

/** A free learner: their account's own session, and their session in the organisation, enrolled in its course. */
async function freeLearner(org?: Awaited<ReturnType<typeof organisation>>, email?: string) {
  const own = await platformAccountSession(ctx, email ? { email } : {});
  const [{ email: address }] = (await ctx.services.sql<
    { email: string }[]
  >`select email from accounts where id = ${own.user.id}`) as unknown as [{ email: string }];
  if (!org) return { own, accountId: own.user.id, email: address, inOrg: null as AuthResponse | null };
  const inOrg = await join(own, org);
  return { own, accountId: own.user.id, email: address, inOrg };
}
async function join(own: AuthResponse, org: Awaited<ReturnType<typeof organisation>>) {
  const joined = await ctx.app.inject({
    method: "POST",
    url: `/v1/public/orgs/${org.owner.slug}/join`,
    headers: bearer(own.token),
    payload: {},
  });
  expect([200, 201], joined.body).toContain(joined.statusCode);
  const inOrg = joined.json() as AuthResponse;
  await ctx.services
    .sql`insert into course_enrollments (tenant_id, course_id, user_id, source) values (${org.tenantId}, ${org.courseId}, ${inOrg.user.id}, 'registration') on conflict do nothing`;
  return inOrg;
}
const homeOf = async (accountId: string) =>
  (
    await ctx.services.sql<{ id: string; tenantId: string }[]>`
    select u.id, u.tenant_id from users u join personal_academies p on p.tenant_id = u.tenant_id where u.account_id = ${accountId}`
  )[0]!;

/** Rows of the companion's tables for this membership, counted on the owner connection. */
async function rowsOf(userId: string): Promise<number> {
  const [{ n }] = (await ctx.services.sql`
    select (select count(*) from mentor_conversations where user_id = ${userId}) + (select count(*) from mentor_messages where user_id = ${userId})
      + (select count(*) from companion_memories where user_id = ${userId}) + (select count(*) from companion_wishes where user_id = ${userId})
      + (select count(*) from companion_notices where user_id = ${userId}) + (select count(*) from companion_path_steps where user_id = ${userId})
      + (select count(*) from companion_settings where user_id = ${userId}) + (select count(*) from companion_summaries where user_id = ${userId})
      + (select count(*) from language_profiles where user_id = ${userId}) + (select count(*) from learner_profiles where user_id = ${userId}) as n`) as unknown as [
    { n: string },
  ];
  return Number(n);
}

describe("the move of per-organisation memories into the platform's (migration 0399)", () => {
  const sql = () => ctx.services.sql;
  const keys = () => ctx.services.personKeys;

  /** What a free learner had at an organisation before ADR 0352, sealed under that membership's key. */
  async function before(
    tenantId: string,
    userId: string,
    label: string,
    courseId: string,
    settings: { paused: boolean; retention: number | null },
    fr: Record<string, string>,
  ) {
    const k = keys();
    await withTenant(sql(), { tenantId, userId }, async (tx) => {
      const [c] = await tx<{ id: string }[]>`
        insert into mentor_conversations (tenant_id, user_id, course_id, scope, title)
        values (${tenantId}, ${userId}, ${courseId}, 'courses', ${await k.encrypt(tx, userId, "mentor_conversations.title", `${label} title`)}) returning id`;
      for (const [seq, role, text] of [
        [1, "user", `${label} asks`],
        [2, "assistant", `${label} answer`],
      ] as const) {
        await tx`insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, api_content)
          values (${tenantId}, ${userId}, ${c!.id}, ${seq}, ${role}, ${await k.encrypt(tx, userId, "mentor_messages.text", text)},
            ${tx.json(await k.sealJson(tx, userId, "mentor_messages.api_content", [{ type: "text", text }]))})`;
      }
      await tx`insert into companion_memories (tenant_id, user_id, kind, text, source, conversation_id)
        values (${tenantId}, ${userId}, 'goal', ${await k.encrypt(tx, userId, "companion_memories.text", `Wants to learn Rust (${label})`)}, 'conversation', ${c!.id})`;
      await tx`insert into companion_summaries (conversation_id, tenant_id, user_id, text)
        values (${c!.id}, ${tenantId}, ${userId}, ${await k.encrypt(tx, userId, "companion_summaries.text", `${label} summary`)})`;
      const [w] = await tx<
        { id: string }[]
      >`insert into companion_wishes (tenant_id, user_id, conversation_id, status, brief)
        values (${tenantId}, ${userId}, ${c!.id}, 'confirmed', ${tx.json(await k.sealJson(tx, userId, "companion_wishes.brief", { topic: `${label} topic` }))}) returning id`;
      await tx`insert into companion_notices (tenant_id, user_id, kind, course_id, wish_id, text)
        values (${tenantId}, ${userId}, 'course', ${courseId}, ${w!.id}, ${await k.encrypt(tx, userId, "companion_notices.text", `${label} topic`)})`;
      await tx`insert into companion_path_steps (tenant_id, user_id, wish_id, course_id, position, reason)
        values (${tenantId}, ${userId}, ${w!.id}, ${courseId}, 1, ${await k.encrypt(tx, userId, "companion_path_steps.reason", `${label} reason`)})`;
      await tx`insert into language_profiles (tenant_id, user_id, language, profile)
        values (${tenantId}, ${userId}, 'fr', ${tx.json(await k.sealJson(tx, userId, "language_profiles.profile", { helpLanguage: "en", goals: [`${label} goal`], purpose: null, skills: fr, source: "self" }))})`;
      await tx`insert into companion_settings (user_id, tenant_id, memory_paused, retention_days) values (${userId}, ${tenantId}, ${settings.paused}, ${settings.retention})`;
      await tx`insert into companion_watchers (tenant_id, user_id) values (${tenantId}, ${userId})`;
      await tx`insert into companion_jobs (tenant_id, user_id, kind, conversation_id, platform, due_at) values (${tenantId}, ${userId}, 'summary', ${c!.id}, false, now() + interval '1 hour')`;
    });
    await withTenant(
      sql(),
      { tenantId },
      (tx) =>
        tx`insert into learner_profiles (user_id, tenant_id, level, interests, background) values (${userId}, ${tenantId}, 'beginner', ${`${label} interests`}, '')`,
    );
  }
  const rerunMigration = () =>
    sql().unsafe(readFileSync(new URL("../migrations/0399_companion_memory_platform.sql", import.meta.url), "utf8"));

  it("merges two organisations' memories and the own one, keeps both where they clash, and does it once", async () => {
    const a = await organisation(),
      b = await organisation();
    const f = await freeLearner();
    // The own memory first.
    await say(f.own, "I want to build my own website with React.");
    const home = await homeOf(f.accountId);
    await withTenant(
      sql(),
      { tenantId: home.tenantId },
      (tx) =>
        tx`insert into learner_profiles (user_id, tenant_id, level, interests, background) values (${home.id}, ${home.tenantId}, null, 'Own interests', '')`,
    );
    // Memberships of the two organisations as they were before: joined directly, so no swap is involved.
    const memberships: string[] = [];
    for (const org of [a, b]) {
      const inOrg = await join(f.own, org);
      memberships.push(inOrg.user.id);
    }
    await before(
      a.tenantId,
      memberships[0]!,
      "A",
      a.courseId,
      { paused: true, retention: 180 },
      { reading: "A2", listening: "A2" },
    );
    await before(b.tenantId, memberships[1]!, "B", b.courseId, { paused: false, retention: 90 }, { speaking: "A1" });
    // French of its own, the latest: where both know a level, it wins.
    await withTenant(sql(), { tenantId: home.tenantId, userId: home.id }, async (tx) => {
      await tx`insert into language_profiles (tenant_id, user_id, language, profile) values (${home.tenantId}, ${home.id}, 'fr',
        ${tx.json(await keys().sealJson(tx, home.id, "language_profiles.profile", { helpLanguage: "en", goals: ["Own goal"], purpose: null, skills: { reading: "B1" }, source: "self" }))})`;
    });

    await rerunMigration();
    const queued = await sql()<
      { userId: string }[]
    >`select user_id from companion_merge_pending where account_id = ${f.accountId}`;
    expect(queued.map((q) => q.userId).sort()).toEqual([...memberships].sort());
    expect(await mergeIntoPlatformMemory(sql(), keys(), academy, quiet)).toBeGreaterThanOrEqual(2);

    // Nothing left at the organisations, everything readable in the one memory.
    for (const m of memberships) expect(await rowsOf(m)).toBe(0);
    const view = await memory(f.own);
    const notes = view.memories.map((n) => n.text);
    expect(notes).toEqual(expect.arrayContaining(["Wants to learn Rust (A)", "Wants to learn Rust (B)"]));
    expect(notes.some((t) => t.includes("React"))).toBe(true);
    expect(view.summaries.map((s) => s.text).sort()).toEqual(expect.arrayContaining(["A summary", "B summary"]));
    expect(view.wishes.map((w) => w.wish.topic).sort()).toEqual(["A topic", "B topic"]);
    // The more protective settings: paused, the shorter retention.
    expect(view).toMatchObject({ paused: true, retentionDays: 90 });
    // The path holds both organisations' courses, read where they are.
    expect(view.path.map((s) => s.courseId).sort()).toEqual([a.courseId, b.courseId].sort());
    expect(view.path.every((s) => s.title === "Kubernetes Networking" && s.reason)).toBe(true);
    // The notices name the course they found.
    expect(view.notices.map((n) => n.courseTitle)).toEqual(["Kubernetes Networking", "Kubernetes Networking"]);
    const listed = await conversations(f.own);
    expect(listed).toHaveLength(3);
    // A moved conversation reads under the record's key; its course binds it to its organisation.
    const moved = await sql()<
      { id: string; contextTenantId: string }[]
    >`select id, context_tenant_id from mentor_conversations where user_id = ${home.id} and course_id is not null`;
    expect(moved.map((c) => c.contextTenantId).sort()).toEqual([a.tenantId, b.tenantId].sort());
    const read = (await call(f.own, "GET", `/v1/mentor/conversations/${moved[0]!.id}`)).json().conversation;
    expect(read.messages.map((m: { text: string }) => m.text)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^[AB] asks$/)]),
    );
    const sealed = await withTenant(
      sql(),
      { tenantId: home.tenantId, userId: home.id },
      (tx) => tx<{ text: string }[]>`select text from companion_memories`,
    );
    const [homeKey] = await sql()<
      { id: string }[]
    >`select id from person_keys where owner_kind = 'user' and owner_id = ${home.id} and status = 'active'`;
    expect(sealed.every((r) => r.text.startsWith(`penc:v1:${homeKey!.id}:`))).toBe(true);
    // One French profile: levels known anywhere, goals of all three.
    const languages = (await call(f.own, "GET", "/v1/companion/languages")).json().languages as {
      language: string;
      goals: string[];
      skills: Record<string, string>;
    }[];
    expect(languages).toHaveLength(1);
    expect(languages[0]!.goals.sort()).toEqual(["A goal", "B goal", "Own goal"]);
    expect(languages[0]!.skills).toMatchObject({ reading: "B1", listening: "A2", speaking: "A1" });
    // The learner profile keeps both texts.
    const interests = (await call(f.own, "GET", "/v1/me/account")).json().profile.interests as string;
    expect(interests).toContain("Own interests");
    expect(interests).toContain("A interests");
    expect(interests).toContain("B interests");
    // Work for later runs on the platform's AI now.
    const jobs = await sql()<
      { platform: boolean }[]
    >`select platform from companion_jobs where user_id = ${home.id} and kind = 'summary' and conversation_id in ${sql()(moved.map((c) => c.id))}`;
    expect(jobs.map((j) => j.platform)).toEqual([true, true]);

    // Once: again, nothing is queued and nothing changes.
    const count = await rowsOf(home.id);
    await rerunMigration();
    expect(await sql()`select 1 from companion_merge_pending where account_id = ${f.accountId}`).toHaveLength(0);
    expect(await mergeIntoPlatformMemory(sql(), keys(), academy, quiet)).toBe(0);
    expect(await rowsOf(home.id)).toBe(count);
  }, 180_000);

  it("leaves the companion of an organisation's own people at the organisation", async () => {
    const org = await organisation();
    // A platform account learns only (a database rule): staff have the organisation's own accounts.
    const trainer = await addUser(ctx.app, org.owner, "trainer");
    await before(org.tenantId, trainer.user.id, "T", org.courseId, { paused: false, retention: null }, {});
    await rerunMigration();
    expect(await sql()`select 1 from companion_merge_pending where user_id = ${trainer.user.id}`).toHaveLength(0);
    await mergeIntoPlatformMemory(sql(), keys(), academy, quiet);
    expect(await rowsOf(trainer.user.id)).toBeGreaterThan(0);
    expect((await memory(trainer)).memories.map((m) => m.text)).toEqual(["Wants to learn Rust (T)"]);
  }, 120_000);
});

describe("the companion's workers and the move (ADR 0352)", () => {
  it("wait for the move of a queued membership, so nothing is left at the organisation", async () => {
    const sql = ctx.services.sql,
      keys = ctx.services.personKeys;
    const org = await organisation();
    const f = await freeLearner(org);
    const member = f.inOrg!.user.id;
    const record = (await companionRecord(sql, academy, f.accountId))!;
    // A conversation from before, at the organisation, with its summary due now.
    const conversation = await withTenant(sql, { tenantId: org.tenantId, userId: member }, async (tx) => {
      const [c] = await tx<
        { id: string }[]
      >`insert into mentor_conversations (tenant_id, user_id, scope) values (${org.tenantId}, ${member}, 'courses') returning id`;
      for (const [seq, role, text] of [
        [1, "user", "I want to learn Helm."],
        [2, "assistant", "Start with charts."],
      ] as const) {
        await tx`insert into mentor_messages (tenant_id, user_id, conversation_id, seq, role, text, api_content)
          values (${org.tenantId}, ${member}, ${c!.id}, ${seq}, ${role}, ${await keys.encrypt(tx, member, "mentor_messages.text", text)}, ${tx.json([{ type: "text", text }])})`;
      }
      await tx`insert into companion_jobs (tenant_id, user_id, kind, conversation_id, platform, due_at) values (${org.tenantId}, ${member}, 'summary', ${c!.id}, true, now() - interval '1 minute')`;
      return c!.id;
    });
    await sql`insert into companion_merge_pending (user_id, account_id) values (${member}, ${f.accountId})`;

    // The move holds the person's lock; the summary job waits for it.
    let entered!: () => void, open!: () => void;
    const inside = new Promise<void>((r) => (entered = r)),
      gate = new Promise<void>((r) => (open = r));
    const moving = sql.begin(async (tx) => {
      await mergeLock(tx, f.accountId);
      entered();
      await gate;
      await mergeOne(
        tx,
        keys,
        { tenantId: org.tenantId, userId: member },
        { tenantId: record.tenantId, userId: record.id },
      );
      await tx`delete from companion_merge_pending where user_id = ${member}`;
    });
    await inside;
    let finished = false;
    const jobs = new CompanionJobs({ sql, keys, gateway: ctx.services.ai, log: ctx.app.log });
    const ticking = jobs.tick().then(() => (finished = true));
    await new Promise((r) => setTimeout(r, 1500));
    expect(finished).toBe(false);
    open();
    await moving;
    await ticking;
    expect(await sql`select 1 from companion_summaries where user_id = ${member}`).toHaveLength(0);
    const [moved] = await sql<
      { userId: string }[]
    >`select user_id from mentor_conversations where id = ${conversation}`;
    expect(moved?.userId).toBe(record.id);
    // The job is taken only under the lock (ADR 0357): the move took it along, it is the record's now.
    // (Another worker may have run it meanwhile: then the record has the summary.)
    const [job] =
      await sql`select 1 from companion_jobs where user_id = ${record.id} and kind = 'summary' and conversation_id = ${conversation}`;
    const [summary] =
      await sql`select 1 from companion_summaries where user_id = ${record.id} and conversation_id = ${conversation}`;
    expect(!!job || !!summary).toBe(true);
    expect(await sql`select 1 from companion_jobs where user_id = ${member}`).toHaveLength(0);
  }, 120_000);

  /** Holds the person's lock as the move does, runs `worker` meanwhile, then moves and lets go. */
  async function duringTheMove<T>(
    f: { accountId: string },
    member: string,
    orgTenant: string,
    worker: () => Promise<T>,
  ): Promise<T> {
    const sql = ctx.services.sql,
      keys = ctx.services.personKeys;
    const record = (await companionRecord(sql, academy, f.accountId))!;
    await sql`insert into companion_merge_pending (user_id, account_id) values (${member}, ${f.accountId}) on conflict do nothing`;
    let entered!: () => void, open!: () => void;
    const inside = new Promise<void>((r) => (entered = r)),
      gate = new Promise<void>((r) => (open = r));
    const moving = sql.begin(async (tx) => {
      await mergeLock(tx, f.accountId);
      entered();
      await gate;
      await mergeOne(
        tx,
        keys,
        { tenantId: orgTenant, userId: member },
        { tenantId: record.tenantId, userId: record.id },
      );
      await tx`delete from companion_merge_pending where user_id = ${member}`;
    });
    await inside;
    const working = worker();
    await new Promise((r) => setTimeout(r, 1500));
    open();
    await moving;
    return working;
  }

  it("keeps a retention job taken while the move runs: it goes with the data (ADR 0357)", async () => {
    const sql = ctx.services.sql,
      keys = ctx.services.personKeys;
    const org = await organisation();
    const f = await freeLearner(org);
    const member = f.inOrg!.user.id;
    const record = (await companionRecord(sql, academy, f.accountId))!;
    await withTenant(sql, { tenantId: org.tenantId, userId: member }, async (tx) => {
      await tx`insert into companion_settings (user_id, tenant_id, memory_paused, retention_days) values (${member}, ${org.tenantId}, false, 30)
        on conflict (user_id) do update set retention_days = 30`;
      await tx`insert into companion_jobs (tenant_id, user_id, kind, platform, due_at) values (${org.tenantId}, ${member}, 'retention', true, now() - interval '1 minute')`;
    });
    const jobs = new CompanionJobs({ sql, keys, gateway: ctx.services.ai, log: ctx.app.log });
    await duringTheMove(f, member, org.tenantId, () => jobs.tick());
    // Wholly after the move: the record has its retention job (due now, or tomorrow once a worker ran it); none is lost.
    expect(await sql`select 1 from companion_jobs where user_id = ${record.id} and kind = 'retention'`).toHaveLength(1);
    expect(await sql`select 1 from companion_jobs where user_id = ${member}`).toHaveLength(0);
  }, 120_000);

  it("lets the radar look for the record when the move took the wish while it waited (ADR 0357)", async () => {
    const sql = ctx.services.sql,
      keys = ctx.services.personKeys;
    const org = await organisation();
    const f = await freeLearner(org);
    const member = f.inOrg!.user.id;
    // A wish and the radar at the organisation, from before ADR 0352.
    await withTenant(sql, { tenantId: org.tenantId, userId: member }, async (tx) => {
      await tx`insert into companion_wishes (tenant_id, user_id, status, brief)
        values (${org.tenantId}, ${member}, 'confirmed', ${tx.json(await keys.sealJson(tx, member, "companion_wishes.brief", { topic: "Kubernetes observability" }))})`;
      await tx`insert into companion_watchers (tenant_id, user_id) values (${org.tenantId}, ${member}) on conflict do nothing`;
    });
    const [{ since }] = (await sql<{ since: Date }[]>`select now() - interval '1 millisecond' as since`) as unknown as [
      { since: Date },
    ];
    const title = "Kubernetes Observability in Practice";
    const c = (await call(org.owner, "POST", "/v1/courses", { title, summary: "Metrics, logs and traces." })).json()
      .course;
    const m = (await call(org.owner, "POST", `/v1/courses/${c.id}/modules`, { title: "Basics" })).json().module;
    await call(org.owner, "POST", `/v1/modules/${m.id}/learning-objects`, {
      type: "reading",
      title: "Metrics",
      content: { body: "Count what matters." },
    });
    expect((await call(org.owner, "POST", `/v1/courses/${c.id}/publish`)).statusCode).toBe(200);
    await sql`insert into course_enrollments (tenant_id, course_id, user_id, source) values (${org.tenantId}, ${c.id}, ${member}, 'registration') on conflict do nothing`;
    await sql`update companion_radar_state set scanned_to = ${since}`;

    await duringTheMove(f, member, org.tenantId, () => runRadar(sql, keys));
    const notices = (await call(f.own, "GET", "/v1/companion/notices")).json().notices as CompanionNotice[];
    expect(notices.filter((n) => n.kind === "course" && n.courseTitle === title)).toHaveLength(1);
    expect(await sql`select 1 from companion_notices where user_id = ${member}`).toHaveLength(0);
  }, 120_000);

  it("goes on with the next person when one fails, and leaves that one queued (ADR 0357)", async () => {
    const sql = ctx.services.sql,
      keys = ctx.services.personKeys;
    const org = await organisation();
    const bad = await freeLearner(org),
      good = await freeLearner(org);
    for (const [who, label] of [
      [bad, "bad"],
      [good, "good"],
    ] as const) {
      const member = who.inOrg!.user.id;
      await withTenant(sql, { tenantId: org.tenantId, userId: member }, async (tx) => {
        const text = await keys.encrypt(tx, member, "companion_memories.text", `Wants to learn Go (${label})`);
        await tx`insert into companion_memories (tenant_id, user_id, kind, text, source) values (${org.tenantId}, ${member}, 'goal', ${text}, 'manual')`;
      });
    }
    // The failing one first in the queue.
    const broken = bad.inOrg!.user.id;
    await sql`insert into companion_merge_pending (user_id, account_id, queued_at) values
      (${broken}, ${bad.accountId}, now() - interval '10 years'), (${good.inOrg!.user.id}, ${good.accountId}, now() - interval '10 years' + interval '1 second')`;
    // A fault of another kind than the key service, for this person alone.
    const decrypt = keys.decrypt.bind(keys);
    const failing = vi.spyOn(keys, "decrypt").mockImplementation((tx, read, value) => {
      if (read.userId === broken) throw new Error("something broke");
      return decrypt(tx, read, value);
    });
    const warned: string[] = [];
    const log = { info: () => undefined, warn: (_o: unknown, msg?: string) => void warned.push(msg ?? "") };
    const moved = await mergeIntoPlatformMemory(sql, keys, academy, log).finally(() => failing.mockRestore());
    expect(moved).toBeGreaterThanOrEqual(1);
    expect(warned.some((w) => w.includes("failed"))).toBe(true);
    expect(await sql`select 1 from companion_merge_pending where user_id = ${broken}`).toHaveLength(1);
    expect(await sql`select 1 from companion_merge_pending where user_id = ${good.inOrg!.user.id}`).toHaveLength(0);
    expect(await rowsOf(good.inOrg!.user.id)).toBe(0);
    expect(await rowsOf(broken)).toBeGreaterThan(0);
    // Once it works again, the entry is done at the next start.
    await mergeIntoPlatformMemory(sql, keys, academy, quiet);
    expect(await sql`select 1 from companion_merge_pending where user_id = ${broken}`).toHaveLength(0);
    expect(await rowsOf(broken)).toBe(0);
  }, 180_000);
});
