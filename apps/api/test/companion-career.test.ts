import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  CareerView,
  DemandTopic,
  MentorConversation,
  MentorStreamEvent,
  SendMentorMessageRequest,
} from "@academy/contracts";
import {
  SESSION_ZONES,
  addUser,
  bearer,
  createTestApp,
  databaseUrlInZone,
  draftCourse,
  offerAiToLearners,
  signup,
  type TestContext,
} from "./helpers.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (who: { token: string }, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

async function turn(user: AuthResponse, id: string, body: SendMentorMessageRequest) {
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, body);
  expect(res.statusCode, res.body).toBe(200);
  return res.body
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent)
    .find((e): e is Extract<MentorStreamEvent, { type: "done" }> => e.type === "done")!;
}

/** A confirmed wish about building websites, for which the organisation has no course. */
async function wantsWebsites(user: AuthResponse) {
  const id = (
    (await call(user, "POST", "/v1/mentor/conversations", { scope: "plan" })).json().conversation as MentorConversation
  ).id;
  await turn(user, id, { text: "I want to learn how to build a website" });
  await turn(user, id, {
    text: "Design and build pages (frontend)",
    answer: { choices: ["Design and build pages (frontend)"] },
  });
  await turn(user, id, { text: "2", answer: { scale: 2 } });
  return (await turn(user, id, { text: "Yes, that fits.", answer: { confirm: true } })).wish!;
}

async function organisation() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const trainer = await addUser(ctx.app, owner, "trainer");
  return { owner, trainer, tenantId: owner.user.tenantId };
}

describe("the companion in the organisation (ADR 0146)", () => {
  it("shows the person their role, lets them aim for another one, alone", async () => {
    const o = await organisation();
    const learner = await addUser(ctx.app, o.owner, "student");
    const t = o.tenantId;
    const [ops] = await ctx.services.sql<
      { id: string }[]
    >`insert into skills (tenant_id, key, name) values (${t}, 'incident-response', 'Incident response') returning id`;
    const [k8s] = await ctx.services.sql<
      { id: string }[]
    >`insert into skills (tenant_id, key, name) values (${t}, 'k8s.services', 'Kubernetes services') returning id`;
    const [operations] = await ctx.services.sql<
      { id: string }[]
    >`insert into job_profiles (tenant_id, name) values (${t}, 'Operations') returning id`;
    const [platform] = await ctx.services.sql<
      { id: string }[]
    >`insert into job_profiles (tenant_id, name) values (${t}, 'Platform engineer') returning id`;
    await ctx.services
      .sql`insert into job_profile_targets (tenant_id, profile_id, skill_id, level) values (${t}, ${operations!.id}, ${ops!.id}, 3), (${t}, ${platform!.id}, ${k8s!.id}, 4)`;
    await ctx.services
      .sql`insert into job_profile_assignments (tenant_id, user_id, profile_id) values (${t}, ${learner.user.id}, ${operations!.id})`;
    await ctx.services
      .sql`insert into skill_assessments (tenant_id, user_id, skill_id, level, reason, assessor_id) values (${t}, ${learner.user.id}, ${ops!.id}, 3, 'Ran the drill', ${o.owner.user.id})`;
    // A course teaching what the target role needs.
    const course = await draftCourse(ctx.app, o.trainer.token, "Services in Kubernetes");
    await call(o.trainer, "POST", `/v1/courses/${course.course.id}/publish`, {});

    const mine = (await call(learner, "GET", "/v1/companion/career")).json() as CareerView;
    expect(mine).toMatchObject({
      inOrganisation: true,
      role: { name: "Operations", skills: [{ name: "Incident response", target: 3, level: 3, status: "met" }] },
      target: null,
    });
    expect(mine.profiles.map((p) => p.name)).toEqual(["Operations", "Platform engineer"]);

    const aimed = (
      await call(learner, "PUT", "/v1/companion/career/target", { profileId: platform!.id })
    ).json() as CareerView;
    expect(aimed.target).toMatchObject({
      name: "Platform engineer",
      skills: [
        {
          name: "Kubernetes services",
          status: "unknown",
          courses: [{ id: course.course.id, title: "Services in Kubernetes" }],
        },
      ],
    });
    // In the person's vault, sealed: the organisation never learns where they want to go.
    const [raw] = await withTenant(
      ctx.services.sql,
      { tenantId: t, userId: learner.user.id },
      (tx) => tx<{ targetProfile: string }[]>`select target_profile from companion_career`,
    );
    expect(raw!.targetProfile).toMatch(/^penc:v1:/);
    expect(
      await withTenant(
        ctx.services.sql,
        { tenantId: t, userId: o.owner.user.id },
        (tx) => tx`select 1 from companion_career`,
      ),
    ).toHaveLength(0);
    expect(((await call(o.owner, "GET", "/v1/companion/career")).json() as CareerView).target).toBeNull();
    expect(
      JSON.stringify((await call(o.owner, "GET", `/v1/admin/users/${learner.user.id}/export`)).json()),
    ).not.toContain("Platform engineer");
    expect((await call(learner, "GET", "/v1/me/export")).json().mentor.memory.targetRole).toBe("Platform engineer");

    expect(
      (await call(learner, "PUT", "/v1/companion/career/target", { profileId: "00000000-0000-4000-8000-000000000000" }))
        .statusCode,
    ).toBe(404);
    expect(
      ((await call(learner, "PUT", "/v1/companion/career/target", { profileId: null })).json() as CareerView).target,
    ).toBeNull();
  });

  it("links skills to ESCO, done by administrators", async () => {
    const o = await organisation();
    const [skill] = await ctx.services.sql<
      { id: string }[]
    >`insert into skills (tenant_id, key, name) values (${o.tenantId}, 'html', 'HTML') returning id`;
    const uri = "http://data.europa.eu/esco/skill/0b3d4b5c-6c6c-4d34-9b0a-1f3c0c3f0a11";
    expect(
      (await call(o.trainer, "PUT", `/v1/admin/skills/${skill!.id}/esco`, { uri, label: "use markup languages" }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call(o.owner, "PUT", `/v1/admin/skills/${skill!.id}/esco`, { uri: "https://example.com/x", label: "x" }))
        .statusCode,
    ).toBe(400);
    expect(
      (await call(o.owner, "PUT", `/v1/admin/skills/${skill!.id}/esco`, { uri, label: "use markup languages" }))
        .statusCode,
    ).toBe(200);
    const [row] = await ctx.services.sql<
      { escoUri: string; escoLabel: string }[]
    >`select esco_uri, esco_label from skills where id = ${skill!.id}`;
    expect(row).toEqual({ escoUri: uri, escoLabel: "use markup languages" });
  });

  it("tells trainers about demand only when people report it, counted, from 5 people on", async () => {
    const o = await organisation();
    const people = await Promise.all(Array.from({ length: 5 }, () => addUser(ctx.app, o.owner, "student")));
    const wishes: Awaited<ReturnType<typeof wantsWebsites>>[] = [];
    for (const p of people) wishes.push(await wantsWebsites(p));
    expect(wishes.every((w) => w.status === "no_match")).toBe(true);
    const demand = async () => (await call(o.trainer, "GET", "/v1/teaching/demand")).json().topics as DemandTopic[];

    // Nobody reported anything: trainers learn nothing.
    expect(await demand()).toEqual([]);
    for (const [i, p] of people.slice(0, 4).entries())
      expect((await call(p, "POST", `/v1/companion/wishes/${wishes[i]!.id}/demand`, { report: true })).statusCode).toBe(
        200,
      );
    // Four aren't enough to be shown.
    expect(await demand()).toEqual([]);
    await call(people[4]!, "POST", `/v1/companion/wishes/${wishes[4]!.id}/demand`, { report: true });
    expect(await demand()).toEqual([
      { topicKey: "web_development", label: "Building websites and web apps", count: 5 },
    ]);
    // Twice is once; taking it back counts down.
    await call(people[4]!, "POST", `/v1/companion/wishes/${wishes[4]!.id}/demand`, { report: true });
    expect((await demand())[0]?.count).toBe(5);
    await call(people[4]!, "POST", `/v1/companion/wishes/${wishes[4]!.id}/demand`, { report: false });
    expect(await demand()).toEqual([]);
    // The same in whatever zone the database session counts: the month read back as a Date never met the date
    // column outside UTC, and the count stayed up (Paris in production).
    for (const zone of SESSION_ZONES) {
      const z = await createTestApp({ databaseUrl: databaseUrlInZone(ctx.config.databaseUrl, zone) });
      try {
        const report = (on: boolean) =>
          z.app.inject({
            method: "POST",
            url: `/v1/companion/wishes/${wishes[4]!.id}/demand`,
            headers: bearer(people[4]!.token),
            payload: { report: on },
          });
        expect((await report(true)).statusCode).toBe(200);
        expect({ zone, count: (await demand())[0]?.count }).toEqual({ zone, count: 5 });
        expect((await report(false)).statusCode).toBe(200);
        expect({ zone, topics: await demand() }).toEqual({ zone, topics: [] });
      } finally {
        await z.close();
      }
    }

    // Only for one's own wishes, and learners don't see the demand.
    expect(
      (await call(people[0]!, "POST", `/v1/companion/wishes/${wishes[1]!.id}/demand`, { report: true })).statusCode,
    ).toBe(404);
    expect((await call(people[0]!, "GET", "/v1/teaching/demand")).statusCode).toBe(403);
  });

  it("has nothing to say about a role to the platform's own learners", async () => {
    const o = await organisation();
    const learner = await addUser(ctx.app, o.owner, "student");
    await ctx.services.sql`update users set external = true where id = ${learner.user.id}`;
    expect(((await call(learner, "GET", "/v1/companion/career")).json() as CareerView).inOrganisation).toBe(false);
    expect((await call(learner, "PUT", "/v1/companion/career/target", { profileId: null })).statusCode).toBe(403);
  });
});
