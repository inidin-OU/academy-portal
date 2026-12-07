import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  CourseAnalytics,
  JobSkill,
  SkillDevelopment,
  SkillMatrix,
  StaffEstimateView,
} from "@academy/contracts";
import type { Claims } from "../src/auth/plugin.js";
import { buildExport } from "../src/modules/organisation/export.js";
import { STAFF_ESTIMATE_OFF } from "../src/modules/job-profiles/staff-estimate.js";
import { unzipStored } from "../src/interop/zip.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/**
 * The learning estimate for staff, switched per organisation (ADR 0328): on by default, shown to
 * others only once an administrator or HR confirmed it isn't used to evaluate performance; off or
 * unconfirmed, none in the skill matrix, skill development, course analytics or the exports.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx.close();
});

type Who = AuthResponse | string;
const call = (u: Who, method: "GET" | "PUT" | "POST" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(typeof u === "string" ? u : u.token),
    ...(payload ? { payload } : {}),
  });
const viaToken = (u: AuthResponse) => {
  const { iat: _iat, exp: _exp, ...claims } = ctx.app.jwt.decode(u.token) as Claims & { iat?: number; exp?: number };
  return ctx.app.jwt.sign({ ...claims, via: "access_token" }, { expiresIn: "5m" });
};
const CONFIRM = { enabled: true, notForPerformanceEvaluation: true } as const;

/** An organisation, a manager, a learner with one job profile skill, a staff estimate of 0.4, and a course on that skill. */
async function org() {
  const owner = await signup(ctx.app);
  const lead = await addUser(ctx.app, owner, "student");
  const learner = await addUser(ctx.app, owner, "student");
  expect(
    (
      await call(owner, "PATCH", `/v1/admin/employment/${learner.user.id}`, {
        managerId: lead.user.id,
        jobTitle: "Engineer",
      })
    ).statusCode,
  ).toBe(200);
  const skill = (await call(owner, "POST", "/v1/job-profiles/skills", { key: "k8s-services", name: "Services" })).json()
    .skill as JobSkill;
  const profile = (
    await call(owner, "POST", "/v1/job-profiles", {
      name: "Operations",
      description: "Run it",
      targets: [{ skillId: skill.id, level: 3 }],
    })
  ).json().profile as { id: string };
  expect(
    (
      await call(lead, "PUT", `/v1/skill-development/${learner.user.id}/profile`, {
        profileId: profile.id,
        previousProfileId: null,
      })
    ).statusCode,
  ).toBe(200);
  const tenantId = owner.user.tenantId;
  await ctx.services
    .sql`insert into mastery (tenant_id, user_id, skill_id, p_mastery, evidence_count, staff_p_mastery, staff_evidence_count)
    values (${tenantId}, ${learner.user.id}, ${skill.id}, 0.7, 6, 0.4, 3)`;
  // A course on the skill the learner started, for the analytics' skills.
  const { course, lo } = await draftCourse(ctx.app, owner.token);
  await ctx.services.sql`update learning_objects set skill_tags = '{k8s-services}' where id = ${lo.id}`;
  await ctx.services
    .sql`insert into lo_progress (tenant_id, user_id, learning_object_id, status) values (${tenantId}, ${learner.user.id}, ${lo.id}, 'in_progress')`;
  return { owner, lead, learner, tenantId, courseId: course.id as string };
}

type Org = Awaited<ReturnType<typeof org>>;
const development = async (actor: AuthResponse, target: AuthResponse) => {
  const r = await call(actor, "GET", `/v1/skill-development/${target.user.id}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as SkillDevelopment;
};
const matrix = async (actor: AuthResponse) =>
  (await call(actor, "GET", "/v1/skill-development/matrix")).json() as SkillMatrix;
const analytics = async (o: Org) =>
  (await call(o.owner, "GET", `/v1/analytics/courses/${o.courseId}`)).json().analytics as CourseAnalytics;

async function organisationExport(o: Org) {
  const [job] = await ctx.services.sql<
    { id: string }[]
  >`insert into organisation_exports (tenant_id, requested_by) values (${o.tenantId}, ${o.owner.user.id}) returning id`;
  // The row goes even when the test runs out of time: a pending one left behind is the oldest the
  // next file's export sweep builds, and its own export then stays pending.
  const built = await buildExport(
    { sql: ctx.services.sql, store: ctx.services.store, keyring: ctx.services.keyring },
    o.tenantId,
    job!.id,
  ).finally(() => ctx.services.sql`delete from organisation_exports where id = ${job!.id}`);
  const body = await ctx.services.store.get(built.key);
  const parts: Buffer[] = [];
  for await (const c of body!) parts.push(Buffer.isBuffer(c) ? c : Buffer.from(c as string));
  const rows = unzipStored(Buffer.concat(parts))
    .get("tables/mastery.jsonl")!
    .toString()
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { userId: string; staffPMastery: unknown });
  return rows.find((r) => r.userId === o.learner.user.id)!;
}

/** Nothing of the estimate reaches others: matrix, skill development, analytics, both exports. */
async function expectWithheld(o: Org, state: "unconfirmed" | "off") {
  const dev = await development(o.lead, o.learner);
  expect(dev.staffEstimate).toBe(state);
  // No estimate, and not "withheld" either: that would read as the person's objection.
  expect(dev.skills[0]).toMatchObject({ learningEstimate: null, learningEvidence: 0, learningEstimateWithheld: false });
  const m = await matrix(o.owner);
  expect(m.staffEstimate).toBe(state);
  expect(m.people.find((p) => p.person.userId === o.learner.user.id)!.skills[0]).toMatchObject({
    learningEstimate: null,
    learningEvidence: 0,
  });
  const a = await analytics(o);
  expect(a.skillEstimates).toBe(state);
  expect(a.skills).toEqual([]);
  expect((await call(o.owner, "GET", `/v1/admin/users/${o.learner.user.id}/export`)).json().learning.mastery).toBe(
    STAFF_ESTIMATE_OFF,
  );
  expect((await organisationExport(o)).staffPMastery).toBe(`[${STAFF_ESTIMATE_OFF}]`);
  // The person keeps their own.
  const own = await development(o.learner, o.learner);
  expect(own.staffEstimate).toBe("shown");
  expect(own.skills[0]).toMatchObject({ learningEstimate: expect.closeTo(0.4), learningEvidence: 3 });
  expect((await call(o.learner, "GET", "/v1/me/export")).json().learning.mastery[0]).toMatchObject({
    staffPMastery: expect.closeTo(0.4),
  });
}

async function expectShown(o: Org) {
  const dev = await development(o.lead, o.learner);
  expect(dev.staffEstimate).toBe("shown");
  expect(dev.skills[0]).toMatchObject({
    learningEstimate: expect.closeTo(0.4),
    learningEvidence: 3,
    learningEstimateWithheld: false,
  });
  const m = await matrix(o.owner);
  expect(m.staffEstimate).toBe("shown");
  expect(m.people.find((p) => p.person.userId === o.learner.user.id)!.skills[0]).toMatchObject({
    learningEstimate: expect.closeTo(0.4),
  });
  const a = await analytics(o);
  expect(a.skillEstimates).toBe("shown");
  expect(a.skills).toEqual([
    expect.objectContaining({ key: "k8s-services", learners: 1, averageMastery: expect.closeTo(0.4) }),
  ]);
  expect((await call(o.owner, "GET", `/v1/admin/users/${o.learner.user.id}/export`)).json().learning.mastery).toEqual([
    expect.objectContaining({ staffPMastery: expect.closeTo(0.4) }),
  ]);
  expect((await organisationExport(o)).staffPMastery).toBeCloseTo(0.4);
}

const audits = async (tenantId: string) =>
  ctx.services.sql<{ action: string; actorId: string; details: Record<string, unknown> }[]>`
    select action, actor_id, details from audit_log where tenant_id = ${tenantId} and action like 'staff_estimate.%' order by seq`;

describe("the learning estimate for staff (ADR 0328)", () => {
  it("is on by default but withheld from others until an administrator confirms its purpose", async () => {
    const o = await org();
    const view = (await call(o.owner, "GET", "/v1/admin/staff-estimate")).json() as StaffEstimateView;
    expect(view).toEqual({ enabled: true, state: "unconfirmed", confirmation: null });
    expect((await matrix(o.owner)).canDecideStaffEstimate).toBe(true);
    expect((await development(o.lead, o.learner)).canDecideStaffEstimate).toBe(false);
    await expectWithheld(o, "unconfirmed");

    // The first use of the skill matrix: on needs the confirmation.
    const bare = await call(o.owner, "PUT", "/v1/admin/staff-estimate", { enabled: true });
    expect(bare.statusCode).toBe(422);
    expect(bare.json().error).toBe("staff_estimate_confirmation_required");
    const ok = await call(o.owner, "PUT", "/v1/admin/staff-estimate", CONFIRM);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ enabled: true, state: "shown", confirmation: { byName: expect.any(String) } });
    await expectShown(o);
    // Confirming again changes nothing and logs nothing.
    expect((await call(o.owner, "PUT", "/v1/admin/staff-estimate", { enabled: true })).statusCode).toBe(200);
    expect(await audits(o.tenantId)).toEqual([
      {
        action: "staff_estimate.confirmed",
        actorId: o.owner.user.id,
        details: { enabled: true, notForPerformanceEvaluation: true, wasOn: true },
      },
    ]);
  }, 60_000);

  it("switched off hides it everywhere, and on again needs a new confirmation", async () => {
    const o = await org();
    expect((await call(o.owner, "PUT", "/v1/admin/staff-estimate", CONFIRM)).statusCode).toBe(200);
    const off = await call(o.owner, "PUT", "/v1/admin/staff-estimate", { enabled: false });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json()).toEqual({ enabled: false, state: "off", confirmation: null });
    await expectWithheld(o, "off");
    // The values aren't deleted: the person's learning path keeps them.
    expect(
      (await ctx.services.sql`select staff_p_mastery from mastery where user_id = ${o.learner.user.id}`)[0]!
        .staffPMastery,
    ).toBeCloseTo(0.4);

    expect((await call(o.owner, "PUT", "/v1/admin/staff-estimate", { enabled: true })).statusCode).toBe(422);
    expect((await call(o.owner, "PUT", "/v1/admin/staff-estimate", CONFIRM)).json()).toMatchObject({ state: "shown" });
    await expectShown(o);
    expect((await audits(o.tenantId)).map((a) => [a.action, a.details.wasOn ?? null])).toEqual([
      ["staff_estimate.confirmed", true],
      ["staff_estimate.switched_off", null],
      ["staff_estimate.confirmed", false],
    ]);
  }, 60_000);

  it("is decided by administrators and HR in the portal only, never with an access token", async () => {
    const o = await org();
    const hr = await addUser(ctx.app, o.owner as AuthResponse & { slug: string }, "hr");
    const trainer = await addUser(ctx.app, o.owner as AuthResponse & { slug: string }, "trainer");
    for (const who of [o.lead, o.learner, trainer]) {
      expect((await call(who, "GET", "/v1/admin/staff-estimate")).statusCode).toBe(403);
      expect((await call(who, "PUT", "/v1/admin/staff-estimate", CONFIRM)).statusCode).toBe(403);
    }
    expect((await call(viaToken(o.owner), "PUT", "/v1/admin/staff-estimate", CONFIRM)).statusCode).toBe(403);
    expect((await call(viaToken(o.owner), "GET", "/v1/admin/staff-estimate")).statusCode).toBe(200);
    expect((await call(viaToken(o.owner), "GET", "/v1/skill-development/matrix")).json().canDecideStaffEstimate).toBe(
      false,
    );
    expect((await call(o.owner, "GET", "/v1/admin/staff-estimate")).json().state).toBe("unconfirmed");

    // HR uses the skill matrix and may confirm it.
    expect((await matrix(hr)).canDecideStaffEstimate).toBe(true);
    const ok = await call(hr, "PUT", "/v1/admin/staff-estimate", CONFIRM);
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await audits(o.tenantId))[0]).toMatchObject({ action: "staff_estimate.confirmed", actorId: hr.user.id });
  });

  it("counts for its own organisation only", async () => {
    const a = await org();
    const b = await org();
    expect((await call(a.owner, "PUT", "/v1/admin/staff-estimate", CONFIRM)).statusCode).toBe(200);
    await expectShown(a);
    await expectWithheld(b, "unconfirmed");
  }, 60_000);
});
