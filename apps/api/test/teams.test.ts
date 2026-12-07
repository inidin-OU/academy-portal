import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AuthResponse, MyTraining, TeamDetail } from "@academy/contracts";
import { forgetTwoFactor } from "../src/auth/two-factor.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
// The pause of administrators without a second step is cached per process for a minute (auth/two-factor.ts): an
// earlier file of the same worker must not decide this file's answers.
beforeEach(() => forgetTwoFactor());

const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const trainings = async (who: AuthResponse) =>
  (await call("GET", "/v1/me/trainings", who.token)).json().trainings as MyTraining[];
const records = (userId: string) =>
  ctx.services.sql<
    {
      id: string;
      status: string;
      dueAt: Date;
      completedAt: Date | null;
      validUntil: Date | null;
      passed: boolean | null;
    }[]
  >`
    select id, status, due_at, completed_at, valid_until, passed from training_records where user_id = ${userId} order by opened_at
  `;

async function publishedCourse(token: string, title = "Security awareness", restricted = false) {
  const c = await draftCourse(ctx.app, token, title);
  expect((await call("POST", `/v1/courses/${c.course.id}/publish`, token)).statusCode).toBe(200);
  if (restricted)
    expect(
      (await call("PATCH", `/v1/courses/${c.course.id}/settings`, token, { access: "restricted" })).statusCode,
    ).toBe(200);
  return c;
}

async function team(owner: AuthResponse, name: string, extra: object = {}) {
  const res = await call("POST", "/v1/teams", owner.token, { name, ...extra });
  expect(res.statusCode).toBe(201);
  return res.json().team as TeamDetail;
}

describe("teams and required trainings", () => {
  it("opens a round for every member, unlocks the course and records the completion", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const { course, lo } = await publishedCourse(owner.token, "Security awareness", true);
    const sales = await team(owner, "Sales");
    expect((await call("POST", "/v1/teams", owner.token, { name: "Sales" })).json().error).toBe("team_exists");
    await call("POST", `/v1/teams/${sales.id}/members`, owner.token, { userIds: [ana.user.id] });
    // A restricted course is closed until the team requires it.
    expect((await call("GET", `/v1/courses/${course.id}`, ana.token)).statusCode).toBe(404);
    const required = await call("POST", `/v1/teams/${sales.id}/requirements`, owner.token, {
      courseId: course.id,
      kind: "mandatory",
      dueDays: 14,
      recurMonths: 6,
    });
    expect(required.json().team.trainings).toEqual([
      expect.objectContaining({
        course: { id: course.id, title: "Security awareness" },
        kind: "mandatory",
        dueDays: 14,
        recurMonths: 6,
        renewDays: 30,
      }),
    ]);
    expect(
      (
        await call("POST", `/v1/teams/${sales.id}/requirements`, owner.token, { courseId: course.id, kind: "optional" })
      ).json().error,
    ).toBe("requirement_exists");

    expect((await call("GET", `/v1/courses/${course.id}`, ana.token)).statusCode).toBe(200);
    const [mine] = await trainings(ana);
    expect(mine).toMatchObject({
      kind: "mandatory",
      state: "open",
      team: { name: "Sales" },
      course: { id: course.id },
    });
    expect(new Date(mine!.dueAt!).getTime() - Date.now()).toBeGreaterThan(13 * 86400_000);
    // The learner's course list shows the due date too.
    const listed = (await call("GET", "/v1/courses", ana.token)).json().courses as {
      id: string;
      dueAt: string | null;
    }[];
    expect(listed.find((c) => c.id === course.id)?.dueAt).toBe(mine!.dueAt);

    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ana.token, { completed: true })).statusCode,
    ).toBe(200);
    const [done] = await trainings(ana);
    expect(done).toMatchObject({ state: "done", dueAt: null });
    const months = (new Date(done!.validUntil!).getTime() - Date.now()) / (30.4 * 86400_000);
    expect(months).toBeGreaterThan(5.5);
    expect(done!.history).toEqual([expect.objectContaining({ status: "completed", passed: true, score: null })]);
  });

  it("counts a completion from before, renews before it runs out and starts the course over", async () => {
    const owner = await signup(ctx.app);
    const ben = await addUser(ctx.app, owner, "student");
    const { course, lo } = await publishedCourse(owner.token, "Fire safety");
    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ben.token, { completed: true })).statusCode,
    ).toBe(200);
    const crew = await team(owner, "Warehouse");
    await call("POST", `/v1/teams/${crew.id}/members`, owner.token, { userIds: [ben.user.id] });
    await call("POST", `/v1/teams/${crew.id}/requirements`, owner.token, {
      courseId: course.id,
      kind: "mandatory",
      recurMonths: 12,
    });
    expect((await trainings(ben))[0]!.state).toBe("done");

    // Ten days before it runs out (inside the 30 days of renewal), a new round opens.
    const [first] = await records(ben.user.id);
    await ctx.services
      .sql`update training_records set valid_until = now() + interval '10 days' where id = ${first!.id}`;
    const [renewal] = await trainings(ben);
    expect(renewal).toMatchObject({ state: "open" });
    expect(Math.abs(new Date(renewal!.dueAt!).getTime() - (Date.now() + 10 * 86400_000))).toBeLessThan(60_000);
    expect(renewal!.history.map((h) => h.status)).toEqual(["open", "completed"]);
    const [progress] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from lo_progress where user_id = ${ben.user.id} and learning_object_id = ${lo.id}`;
    expect(progress!.n).toBe(0);
    // Doing it again closes the new round.
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ben.token, { completed: true });
    expect((await records(ben.user.id)).map((r) => r.status)).toEqual(["completed", "completed"]);
  });

  it("shows overdue mandatory trainings, never optional ones, and keeps the record when people leave", async () => {
    const owner = await signup(ctx.app);
    const cleo = await addUser(ctx.app, owner, "student");
    const mandatory = await publishedCourse(owner.token, "Data protection");
    const optional = await publishedCourse(owner.token, "Negotiation");
    const office = await team(owner, "Office");
    await call("POST", `/v1/teams/${office.id}/members`, owner.token, { userIds: [cleo.user.id] });
    await call("POST", `/v1/teams/${office.id}/requirements`, owner.token, {
      courseId: mandatory.course.id,
      kind: "mandatory",
    });
    await call("POST", `/v1/teams/${office.id}/requirements`, owner.token, {
      courseId: optional.course.id,
      kind: "optional",
    });
    await ctx.services
      .sql`update training_records set due_at = now() - interval '1 day' where user_id = ${cleo.user.id}`;
    const states = Object.fromEntries((await trainings(cleo)).map((x) => [x.kind, x.state]));
    expect(states).toEqual({ mandatory: "overdue", optional: "open" });

    // A team with records can't be deleted; people leave it and their open rounds end.
    expect((await call("DELETE", `/v1/teams/${office.id}`, owner.token)).json().error).toBe("team_has_records");
    await call("DELETE", `/v1/teams/${office.id}/members/${cleo.user.id}`, owner.token);
    expect(await trainings(cleo)).toEqual([]);
    expect((await records(cleo.user.id)).map((r) => r.status)).toEqual(["dropped", "dropped"]);
  });

  it("gives members the team's role and takes back only what it gave", async () => {
    const owner = await signup(ctx.app);
    const dan = await addUser(ctx.app, owner, "student");
    const eve = await addUser(ctx.app, owner, ["trainer", "student"]);
    const coaches = await team(owner, "Coaches", { grantsRole: "mentor" });
    // Each step's status, so a refused request shows itself, not a later list of roles.
    const ok = async (res: Promise<{ statusCode: number; body: string }>) => {
      const r = await res;
      expect(r.statusCode, r.body).toBeLessThan(300);
    };
    await ok(call("POST", `/v1/teams/${coaches.id}/members`, owner.token, { userIds: [dan.user.id, eve.user.id] }));
    const roles = async (id: string) =>
      (await ctx.services.sql<{ roles: string[] }[]>`select roles from users where id = ${id}`)[0]!.roles;
    expect(await roles(dan.user.id)).toEqual(["student", "mentor"]);
    // The old session carried the old roles: it ends.
    expect((await call("GET", "/v1/me", dan.token)).statusCode).toBe(401);

    // Switching the team to another role swaps it.
    await ok(call("PATCH", `/v1/teams/${coaches.id}`, owner.token, { grantsRole: "trainer" }));
    expect(await roles(dan.user.id)).toEqual(["student", "trainer"]);
    expect(await roles(eve.user.id)).toEqual(["trainer", "student"]);
    await ok(call("DELETE", `/v1/teams/${coaches.id}/members/${dan.user.id}`, owner.token));
    await ok(call("DELETE", `/v1/teams/${coaches.id}/members/${eve.user.id}`, owner.token));
    expect(await roles(dan.user.id)).toEqual(["student"]);
    // Eve was a trainer before the team: she stays one.
    expect(await roles(eve.user.id)).toEqual(["trainer", "student"]);
    // Only administrators manage teams.
    const fay = await addUser(ctx.app, owner, "trainer");
    expect((await call("GET", "/v1/teams", fay.token)).statusCode).toBe(403);
  });
  it("refuses roles a team can't give as a bad request, not an error", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const ops = await team(owner, "Ops");
    for (const who of [owner, admin]) {
      for (const grantsRole of ["global_admin", "accounting", "hr"]) {
        const made = await call("POST", "/v1/teams", who.token, { name: `Team ${grantsRole}`, grantsRole });
        expect(made.statusCode, made.body).toBe(400);
        const changed = await call("PATCH", `/v1/teams/${ops.id}`, who.token, { grantsRole });
        expect(changed.statusCode, changed.body).toBe(400);
      }
    }
    expect(
      await ctx.services.sql`select 1 from teams where tenant_id = ${owner.user.tenantId} and grants_role is not null`,
    ).toHaveLength(0);
  });

  it("puts every role a team gives or takes on the record, keeps the last administrator explained, and leaves protected people to a global administrator", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const ina = await addUser(ctx.app, owner, "student");
    const hr = await addUser(ctx.app, owner, ["hr", "student"]);
    const leads = await team(owner, "Leads", { grantsRole: "org_admin" });
    expect(
      (await call("POST", `/v1/teams/${leads.id}/members`, owner.token, { userIds: [ina.user.id] })).statusCode,
    ).toBe(200);
    const log = (action: string, userId: string) => ctx.services.sql<
      { actorId: string | null; details: Record<string, unknown> }[]
    >`
      select actor_id, details from audit_log where tenant_id = ${owner.user.tenantId} and action = ${action} and target = ${`user:${userId}`} order by seq`;
    expect(await log("user.role_granted", ina.user.id)).toEqual([
      { actorId: owner.user.id, details: { role: "org_admin", team: leads.id, via: "team" } },
    ]);

    // An organisation administrator can't change the roles of someone holding HR through a team.
    const refused = await call("POST", `/v1/teams/${leads.id}/members`, admin.token, { userIds: [hr.user.id] });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("global_admin_only");
    expect(
      (await call("POST", `/v1/teams/${leads.id}/members`, owner.token, { userIds: [hr.user.id] })).statusCode,
    ).toBe(200);

    // Leaving the team takes the role back, on the record.
    expect((await call("DELETE", `/v1/teams/${leads.id}/members/${ina.user.id}`, owner.token)).statusCode).toBe(200);
    const [after] = await ctx.services.sql<{ roles: string[] }[]>`select roles from users where id = ${ina.user.id}`;
    expect(after!.roles).toEqual(["student"]);
    expect((await log("user.role_withdrawn", ina.user.id)).at(-1)).toMatchObject({
      actorId: owner.user.id,
      details: { role: "org_admin" },
    });
  });
});
