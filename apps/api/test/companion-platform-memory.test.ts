import { createPublicAiTestApp } from "./public-fixtures.js";
// A free learner's one companion memory, the platform's (ADR 0352), and their own courses at organisations.
// The move of per-organisation memories and the workers during it are in companion-platform-memory-move.test.ts.
import { randomUUID } from "node:crypto";
import { mergeOne } from "../src/companion/merge.js";
import { platformAiDayKey } from "../src/auth/premium.js";
import { localDay } from "../src/time/calendar.js";
import { zoneOfPerson } from "../src/time/zones.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  LearningWish,
  type AuthResponse,
  type CompanionMemoryView,
  type CompanionNotice,
  type MentorStreamEvent,
  type OrganisationContractsView,
} from "@academy/contracts";
import {
  addUser,
  bearer,
  offerAiToLearners,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { reindexCourse } from "../src/ai/knowledge.js";
import { companionRecord } from "../src/companion/home.js";
import { coursesElsewhere, findCourses } from "../src/companion/courses.js";
import { remindPaths, runRadar } from "../src/companion/radar.js";
import { personalAcademy } from "../src/commons/academy.js";
import { sweepExports } from "../src/modules/organisation/contract-duties.js";
import { unzipStored } from "../src/interop/zip.js";

/**
 * A free learner's companion has one memory, the platform's (ADR 0352): the same in their own
 * session and inside any organisation's course, on the platform's AI and budget, out of every
 * organisation's reach, in their own export and gone with their account.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicAiTestApp();
}, 60_000);
afterAll(() => ctx.close());

const PASSWORD = "Learning pass phrase 7!";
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

describe("one companion memory for a free learner, the platform's (ADR 0352)", () => {
  it("reports a missing path-position aggregate and rolls the merge back", async () => {
    const source = await signup(ctx.app);
    const from = { tenantId: source.user.tenantId, userId: source.user.id };
    const to = { tenantId: randomUUID(), userId: randomUUID() };
    const conversation = randomUUID();
    // The merge fills in the original organisation on legacy knowledge conversations before it reads the path.
    await ctx.services.sql`insert into mentor_conversations (id, tenant_id, user_id, scope)
      values (${conversation}, ${from.tenantId}, ${from.userId}, 'knowledge')`;
    await expect(
      ctx.services.sql.begin(async (tx) => {
        const connection = new Proxy(tx, {
          apply(target, receiver, args) {
            if (Array.isArray(args[0]) && String(args[0][0]).includes("coalesce(max(position)"))
              return Promise.resolve([]);
            return Reflect.apply(target, receiver, args);
          },
        });
        return mergeOne(connection, ctx.services.personKeys, from, to);
      }),
    ).rejects.toThrow("could not read the last learning path position during the companion merge");
    const [row] = await ctx.services.sql`select context_tenant_id from mentor_conversations where id = ${conversation}`;
    expect(row).toEqual({ contextTenantId: null });
  });

  it("is the same in the own session and in an organisation's course, on the platform's AI and budget", async () => {
    const org = await organisation();
    const f = await freeLearner(org);
    const inOrg = f.inOrg!;

    const own = await say(f.own, "I want to build my own website with React. Where do I start?");
    const noted =
      own.all.find((e): e is Extract<MentorStreamEvent, { type: "memory" }> => e.type === "memory")?.memories ?? [];
    expect(noted.map((m) => m.text).join(" ")).toContain("React");
    // In the organisation's course: its material answers, the same memory goes with it.
    const course = await say(inOrg, "Why does a Service need a stable virtual IP?", { courseId: org.courseId });

    const home = await homeOf(f.accountId);
    for (const who of [f.own, inOrg]) {
      expect((await memory(who)).memories.map((m) => m.id)).toEqual(expect.arrayContaining(noted.map((m) => m.id)));
      expect(await conversations(who)).toEqual(expect.arrayContaining([own.id, course.id]));
    }
    // Both conversations are in the one vault, under the record in the personal academy; nothing at the organisation.
    const rows = await ctx.services.sql<
      { id: string; tenantId: string; userId: string; contextTenantId: string | null }[]
    >`
      select id, tenant_id, user_id, context_tenant_id from mentor_conversations where id in (${own.id}, ${course.id})`;
    expect(rows.every((r) => r.userId === home.id && r.tenantId === home.tenantId)).toBe(true);
    expect(rows.find((r) => r.id === course.id)?.contextTenantId).toBe(org.tenantId);
    expect(await rowsOf(inOrg.user.id)).toBe(0);
    // The course's passages came from the organisation's material.
    const [asked] = await ctx.services.sql<
      { sources: { courseId: string }[] }[]
    >`select sources from mentor_messages where conversation_id = ${course.id} and role = 'user'`;
    expect(asked!.sources.map((s) => s.courseId)).toContain(org.courseId);

    // The platform's AI served both, recorded for the record, none under the organisation.
    const usage = await ctx.services.sql<{ tenantId: string; platform: boolean | null; provider: string }[]>`
      select tenant_id, served_by_platform as platform, provider from ai_usage where user_id in (${home.id}, ${inOrg.user.id}) and feature = 'mentor'`;
    expect(usage).toHaveLength(2);
    expect(
      usage.every((u) => u.tenantId === home.tenantId && u.platform === true && u.provider.startsWith("platform:")),
    ).toBe(true);

    // The platform's budget for the person counts inside the organisation too; the organisation's own doesn't.
    await ctx.services.sql`update tenants set ai_daily_token_budget = 1 where id = ${org.tenantId}`;
    const again = (await call(inOrg, "POST", "/v1/mentor/conversations", { courseId: org.courseId })).json()
      .conversation.id as string;
    expect(
      (await call(inOrg, "POST", `/v1/mentor/conversations/${again}/messages`, { text: "And NodePort?" })).statusCode,
    ).toBe(200);
    // The person's counter today and tomorrow, so their midnight changes nothing (ADR 0518).
    const zone = await zoneOfPerson(ctx.services.sql, f.accountId);
    const days = [new Date(), new Date(Date.now() + 86_400_000)].map((at) =>
      platformAiDayKey(f.accountId, localDay(zone, at)),
    );
    for (const day of days) await ctx.services.redis.set(day, "100000", "EX", 600);
    const limited = await call(inOrg, "POST", `/v1/mentor/conversations/${again}/messages`, { text: "One more?" });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error).toBe("premium_limit");
    await ctx.services.redis.del(...days);

    // The course's conversation goes on in the organisation only, where its material is.
    const elsewhere = await call(f.own, "POST", `/v1/mentor/conversations/${course.id}/messages`, {
      text: "Continue here?",
    });
    expect(elsewhere.statusCode).toBe(409);
    expect(elsewhere.json().error).toBe("conversation_elsewhere");

    // The profile is the platform's too: saved in the organisation, read in the own session.
    expect((await call(inOrg, "PATCH", "/v1/me", { interests: "Web development, Kubernetes" })).statusCode).toBe(200);
    expect((await call(f.own, "GET", "/v1/me/account")).json().profile.interests).toBe("Web development, Kubernetes");
    const [profile] = await ctx.services.sql<
      { userId: string }[]
    >`select user_id from learner_profiles where user_id in (${home.id}, ${inOrg.user.id})`;
    expect(profile?.userId).toBe(home.id);

    // A course of the organisation on the one path, shown in both sessions.
    expect((await call(inOrg, "POST", "/v1/companion/path", { courseId: org.courseId })).statusCode).toBe(200);
    for (const who of [f.own, inOrg]) {
      expect(
        ((await call(who, "GET", "/v1/companion/path")).json().steps as { courseId: string; title: string }[]).map(
          (s) => [s.courseId, s.title],
        ),
      ).toEqual([[org.courseId, "Kubernetes Networking"]]);
    }
  }, 120_000);

  it("is out of the organisation's reach: its views, exports, figures and erasure", async () => {
    const org = await organisation();
    const f = await freeLearner(org);
    const inOrg = f.inOrg!;
    await say(f.own, "I want to learn Rust for embedded devices.");
    await say(inOrg, "Why does a Service need a stable virtual IP?", { courseId: org.courseId });
    const home = await homeOf(f.accountId);

    // The administrator's export of the person, and their database session, show nothing of it.
    const byAdmin = await call(org.owner, "GET", `/v1/admin/users/${inOrg.user.id}/export`);
    expect(byAdmin.statusCode).toBe(200);
    expect(byAdmin.body).not.toContain("Rust");
    expect(byAdmin.body).not.toContain("stable virtual IP");
    const seen = await withTenant(
      ctx.services.sql,
      { tenantId: org.tenantId, userId: org.owner.user.id, system: true },
      (tx) =>
        tx`select id from mentor_conversations union all select id from companion_memories union all select conversation_id from companion_summaries`,
    );
    expect(seen).toHaveLength(0);
    // Nor with the record's id: another organisation's tenant hides the personal academy's rows.
    expect(
      await withTenant(
        ctx.services.sql,
        { tenantId: org.tenantId, userId: home.id },
        (tx) => tx`select id from mentor_conversations`,
      ),
    ).toHaveLength(0);
    // The organisation's figures don't count the free learner's answers; its AI overview has none of their calls.
    const overview = (await call(org.owner, "GET", "/v1/analytics/overview")).json().overview;
    expect(overview.ai).toMatchObject({ requests30d: 0, groundedRate: null });
    const [stats] = await ctx.services.sql<
      { n: number }[]
    >`select coalesce(sum(answers), 0)::int as n from companion_stats where tenant_id = ${org.tenantId}`;
    expect(stats!.n).toBe(0);

    // The organisation's export (Terms § 11, ADR 0276): none of it.
    expect((await call(org.owner, "POST", "/v1/admin/organisation/exports")).statusCode).toBe(200);
    await sweepExports(
      {
        sql: ctx.services.sql,
        mailer: ctx.services.mailer,
        config: ctx.config,
        store: ctx.services.store,
        keyring: ctx.services.keyring,
      },
      quiet,
    );
    const ready = (await call(org.owner, "GET", "/v1/admin/organisation/contracts")).json<OrganisationContractsView>()
      .exports[0]!;
    const zip = unzipStored(
      (await call(org.owner, "GET", `/v1/admin/organisation/exports/${ready.id}/download`)).rawPayload,
    );
    const whole = [...zip.values()].map((b) => b.toString()).join("\n");
    expect(whole).not.toContain(home.id);
    expect(whole).not.toContain("Rust");

    // The person's own export holds it, from either session.
    for (const who of [f.own, inOrg]) {
      const mine = (await call(who, "GET", "/v1/me/export")).json();
      expect(JSON.stringify(mine.platformCompanion.memory.notes)).toContain("Rust");
      expect(mine.platformCompanion.conversations).toHaveLength(2);
    }

    // The organisation erasing its membership leaves the platform's memory alone.
    expect((await call(org.owner, "DELETE", `/v1/admin/users/${inOrg.user.id}`)).statusCode).toBe(200);
    expect(JSON.stringify((await memory(f.own)).memories)).toContain("Rust");
    expect(await conversations(f.own)).toHaveLength(2);
  }, 120_000);

  it("goes with the account when the person deletes it", async () => {
    const org = await organisation();
    const f = await freeLearner(org);
    await say(f.own, "I want to learn Go.");
    await say(f.inOrg!, "Why does a Service need a stable virtual IP?", { courseId: org.courseId });
    const home = await homeOf(f.accountId);
    expect(await rowsOf(home.id)).toBeGreaterThan(0);

    expect((await call(f.own, "DELETE", "/v1/me/account", { confirm: "delete", password: PASSWORD })).statusCode).toBe(
      202,
    );
    await ctx.app.finishAccountDeletions(new Date(Date.now() + 49 * 60 * 60_000));
    expect(await rowsOf(home.id)).toBe(0);
    const keys = await ctx.services.sql<
      { status: string }[]
    >`select status from person_keys where owner_kind = 'user' and owner_id = ${home.id}`;
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.status === "destroyed")).toBe(true);
    const [record] = await ctx.services.sql<
      { erased: boolean }[]
    >`select erased_at is not null as erased from users where id = ${home.id}`;
    expect(record?.erased).toBe(true);
  }, 120_000);

  it("leaves an organisation's own people with its companion, its AI and their vault there", async () => {
    const org = await organisation();
    await offerAiToLearners(ctx.app, org.owner);
    const trainer = await addUser(ctx.app, org.owner, "trainer");
    const student = await addUser(ctx.app, org.owner, "student");
    await ctx.services
      .sql`insert into course_enrollments (tenant_id, course_id, user_id, source) values (${org.tenantId}, ${org.courseId}, ${student.user.id}, 'assigned')`;
    for (const who of [trainer, student]) {
      const { id } = await say(who, "Why does a Service need a stable virtual IP?", { courseId: org.courseId });
      const [c] = await ctx.services.sql<
        { tenantId: string; userId: string }[]
      >`select tenant_id, user_id from mentor_conversations where id = ${id}`;
      expect(c).toEqual({ tenantId: org.tenantId, userId: who.user.id });
      const [u] = await ctx.services.sql<
        { platform: boolean | null }[]
      >`select served_by_platform as platform from ai_usage where user_id = ${who.user.id} and feature = 'mentor'`;
      expect(u?.platform).toBe(false);
      expect((await call(who, "GET", "/v1/me/export")).json().platformCompanion).toBeUndefined();
    }
  }, 120_000);
});

describe("a free learner's own courses at organisations count as theirs (ADR 0352)", () => {
  const sql = () => ctx.services.sql;
  const notices = async (who: AuthResponse) =>
    (await call(who, "GET", "/v1/companion/notices")).json().notices as CompanionNotice[];
  async function unlisted(org: Awaited<ReturnType<typeof organisation>>, title: string) {
    const c = (await call(org.owner, "POST", "/v1/courses", { title, summary: "Volumes and claims." })).json().course;
    const m = (await call(org.owner, "POST", `/v1/courses/${c.id}/modules`, { title: "Basics" })).json().module;
    await call(org.owner, "POST", `/v1/modules/${m.id}/learning-objects`, {
      type: "reading",
      title: "Volumes",
      content: { body: "A volume outlives a pod." },
    });
    expect((await call(org.owner, "POST", `/v1/courses/${c.id}/publish`)).statusCode).toBe(200);
    return c.id as string;
  }

  it("shows a course they are booked into as mine, counts its progress for the path, and leaves others unseen", async () => {
    const org = await organisation();
    const other = await unlisted(org, "Kubernetes Storage");
    await sql()`update courses set listed_publicly = false where tenant_id = ${org.tenantId}`;
    const f = await freeLearner(org);
    const inOrg = f.inOrg!;
    const record = (await companionRecord(sql(), academy, f.accountId))!;
    const person = { tenantId: record.tenantId, userId: record.id, platformLearner: true, accountId: f.accountId };

    // The course search: the enrolled one as "mine", the other one not at all.
    const provider = await ctx.services.ai.platformProvider("chat.companion");
    const found = await withTenant(sql(), { tenantId: record.tenantId, userId: record.id }, (tx) =>
      findCourses(
        { sql: sql() },
        tx,
        provider,
        person,
        LearningWish.parse({ topic: "Kubernetes networking and storage" }),
      ),
    );
    expect(found.matches.find((m) => m.courseId === org.courseId)).toMatchObject({
      source: "mine",
      title: "Kubernetes Networking",
    });
    expect(found.matches.map((m) => m.courseId)).not.toContain(other);
    expect([...(await coursesElsewhere(sql(), f.accountId, [org.courseId, other])).keys()]).toEqual([org.courseId]);

    // The path reminder sees the progress made in the organisation.
    expect((await call(inOrg, "POST", "/v1/companion/path", { courseId: org.courseId })).statusCode).toBe(200);
    await withTenant(
      sql(),
      { tenantId: record.tenantId, userId: record.id },
      (tx) => tx`update companion_path_steps set added_at = now() - interval '8 days'`,
    );
    const [lo] = await sql()<
      { id: string }[]
    >`select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id where m.course_id = ${org.courseId} limit 1`;
    await sql()`insert into lo_progress (tenant_id, user_id, learning_object_id, status, updated_at) values (${org.tenantId}, ${inOrg.user.id}, ${lo!.id}, 'in_progress', now())`;
    await remindPaths(sql(), ctx.services.personKeys);
    expect((await notices(f.own)).filter((n) => n.kind === "path_reminder")).toEqual([]);
    await sql()`update lo_progress set updated_at = now() - interval '8 days' where user_id = ${inOrg.user.id}`;
    await remindPaths(sql(), ctx.services.personKeys);
    expect((await notices(f.own)).filter((n) => n.kind === "path_reminder")).toHaveLength(1);
  }, 120_000);

  it("lets the radar point to a new course they are booked into, and to no other unlisted one", async () => {
    const org = await organisation();
    const f = await freeLearner(org);
    const record = (await companionRecord(sql(), academy, f.accountId))!;
    await withTenant(sql(), { tenantId: record.tenantId, userId: record.id }, async (tx) => {
      await tx`insert into companion_wishes (tenant_id, user_id, status, brief)
        values (${record.tenantId}, ${record.id}, 'confirmed', ${tx.json(await ctx.services.personKeys.sealJson(tx, record.id, "companion_wishes.brief", { topic: "Kubernetes storage" }))})`;
      await tx`insert into companion_watchers (tenant_id, user_id) values (${record.tenantId}, ${record.id}) on conflict do nothing`;
    });
    // Other files run the radar on the same database at the same time: look from just before these two
    // courses, and only at them (a listed course elsewhere may match the wish too).
    const [{ since }] = (await sql()<
      { since: Date }[]
    >`select now() - interval '1 millisecond' as since`) as unknown as [{ since: Date }];
    const titles = ["Kubernetes Storage Deep Dive", "Kubernetes Storage for Admins"];
    const booked = await unlisted(org, titles[0]!);
    await unlisted(org, titles[1]!);
    await sql()`update courses set listed_publicly = false where tenant_id = ${org.tenantId}`;
    await sql()`insert into course_enrollments (tenant_id, course_id, user_id, source) values (${org.tenantId}, ${booked}, ${f.inOrg!.user.id}, 'registration')`;
    await sql()`update companion_radar_state set scanned_to = ${since}`;
    await runRadar(sql(), ctx.services.personKeys);
    const seen = (await notices(f.own))
      .filter((n) => n.kind === "course" && titles.includes(n.courseTitle ?? ""))
      .map((n) => n.courseTitle);
    expect([...new Set(seen)]).toEqual([titles[0]]);
  }, 120_000);
});
