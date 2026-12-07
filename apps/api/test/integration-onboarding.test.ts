import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());
const call = (token: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
async function machine(owner: AuthResponse, scopes: string[]) {
  const created = await call(owner.token, "POST", "/v1/integrations/machine-clients", { name: "n8n", scopes });
  expect(created.statusCode, created.body).toBe(201);
  const c = created.json() as { client: { id: string }; secret: string };
  const issued = await ctx.app.inject({
    method: "POST",
    url: "/v1/integration-oauth/token",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: "Basic " + Buffer.from(c.client.id + ":" + c.secret).toString("base64"),
    },
    payload: "grant_type=client_credentials",
  });
  return { id: c.client.id, token: issued.json().access_token as string };
}

describe("onboarding through the integration API", () => {
  it("finds people by email and HR id, invites them again and deactivates them", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["people:read", "people:write"]);
    const created = (
      await call(m.token, "PUT", "/v1/integration-api/people", {
        email: `neu@${owner.slug}.test`,
        name: "Neu",
        employeeNumber: "E-17",
      })
    ).json().person;
    expect(created).toMatchObject({ employeeNumber: "E-17", joinedAt: null });

    const byEmail = (await call(m.token, "GET", `/v1/integration-api/people?email=NEU@${owner.slug}.test`)).json();
    expect(byEmail.items).toEqual([created]);
    expect((await call(m.token, "GET", "/v1/integration-api/people?employeeNumber=E-17")).json().items).toEqual([
      created,
    ]);
    expect((await call(m.token, "GET", "/v1/integration-api/people?employeeNumber=E-18")).json().items).toEqual([]);
    expect((await call(m.token, "GET", `/v1/integration-api/people/${created.id}`)).json()).toEqual(created);
    expect(
      (await call(m.token, "GET", `/v1/integration-api/people/${(await signup(ctx.app)).user.id}`)).statusCode,
    ).toBe(404);

    const invited = await call(m.token, "POST", `/v1/integration-api/people/${created.id}/invitation`);
    expect(invited.statusCode, invited.body).toBe(200);
    expect(invited.json()).toEqual({ personId: created.id, invitation: "sent" });
    const joined = await addUser(ctx.app, owner, "student");
    expect((await call(m.token, "POST", `/v1/integration-api/people/${joined.user.id}/invitation`)).json().error).toBe(
      "already_joined",
    );

    const off = await call(m.token, "POST", `/v1/integration-api/people/${joined.user.id}/deactivate`);
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json()).toMatchObject({ changed: true, person: { status: "inactive" } });
    expect(
      (await call(m.token, "POST", `/v1/integration-api/people/${joined.user.id}/deactivate`)).json().changed,
    ).toBe(false);
    // Signed out at once.
    expect((await call(joined.token, "GET", "/v1/me")).statusCode).toBe(401);
    expect(
      (await call(m.token, "POST", `/v1/integration-api/people/${joined.user.id}/reactivate`)).json(),
    ).toMatchObject({ changed: true, person: { status: "active" } });
    expect((await call(m.token, "POST", `/v1/integration-api/people/${owner.user.id}/deactivate`)).json().error).toBe(
      "person_is_admin",
    );
    const [logged] = await ctx.services.sql<
      { details: { machineClientId: string } }[]
    >`select details from audit_log where target = ${"user:" + joined.user.id} and action = 'user.suspended'`;
    expect(logged!.details.machineClientId).toBe(m.id);
  });

  it("never deactivates or brings back people with administrative roles", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const m = await machine(admin, ["people:read", "people:write"]);
    const suspended = async (id: string) =>
      (await ctx.services.sql<{ s: Date | null }[]>`select suspended_at as s from users where id = ${id}`)[0]!.s;
    for (const role of ["hr", "accounting", "org_admin"] as const) {
      const target = await addUser(ctx.app, owner, role);
      // The machine client of an organisation administrator, and the administrator's own session.
      for (const token of [m.token, admin.token]) {
        const off = await call(token, "POST", `/v1/integration-api/people/${target.user.id}/deactivate`);
        expect(off.statusCode, `${role}: ${off.body}`).toBe(409);
        expect(off.json().error).toBe("person_is_admin");
      }
      expect(await suspended(target.user.id)).toBeNull();
      expect((await call(target.token, "GET", "/v1/me")).statusCode).toBe(200);
    }
    // Nor brings one back whom the directory suspended.
    const hr = await addUser(ctx.app, owner, "hr");
    await ctx.services.sql`update users set suspended_at = now() where id = ${hr.user.id}`;
    expect((await call(m.token, "POST", `/v1/integration-api/people/${hr.user.id}/reactivate`)).json().error).toBe(
      "person_is_admin",
    );
    expect(await suspended(hr.user.id)).not.toBeNull();
  });

  it("makes classes, sets their members and assigns them courses", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["classes:read", "classes:write", "enrollments:write"]);
    const learner = await addUser(ctx.app, owner, "student");
    const trainer = await addUser(ctx.app, owner, "trainer");
    const { course } = await draftCourse(ctx.app, owner.token);

    const made = await call(m.token, "POST", "/v1/integration-api/classes", { name: "Start November" });
    expect(made.statusCode, made.body).toBe(201);
    const klass = made.json();
    expect(klass).toMatchObject({ name: "Start November", access: "internal", learners: 0 });
    expect((await call(m.token, "POST", "/v1/integration-api/classes", { name: "Start November" })).json().error).toBe(
      "class_exists",
    );
    expect(
      (await call(m.token, "POST", "/v1/integration-api/classes", { name: "Offen", access: "public" })).statusCode,
    ).toBe(400);

    const put = await call(m.token, "PUT", `/v1/integration-api/classes/${klass.id}/members/${learner.user.id}`, {});
    expect(put.json()).toEqual({ classId: klass.id, personId: learner.user.id, role: "learner", changed: true });
    expect(
      (await call(m.token, "PUT", `/v1/integration-api/classes/${klass.id}/members/${learner.user.id}`, {})).json()
        .changed,
    ).toBe(false);
    expect(
      (
        await call(m.token, "PUT", `/v1/integration-api/classes/${klass.id}/members/${learner.user.id}`, {
          role: "teacher",
        })
      ).json().error,
    ).toBe("not_a_trainer");
    expect(
      (
        await call(m.token, "PUT", `/v1/integration-api/classes/${klass.id}/members/${trainer.user.id}`, {
          role: "teacher",
        })
      ).json().changed,
    ).toBe(true);

    const assigned = await call(m.token, "POST", `/v1/integration-api/classes/${klass.id}/courses`, {
      courseId: course.id,
      dueAt: "2026-12-01T00:00:00.000Z",
    });
    expect(assigned.statusCode, assigned.body).toBe(201);
    expect(assigned.json()).toEqual({
      classId: klass.id,
      courseId: course.id,
      dueAt: "2026-12-01T00:00:00.000Z",
      created: true,
    });
    expect(
      (await call(m.token, "POST", `/v1/integration-api/classes/${klass.id}/courses`, { courseId: course.id }))
        .statusCode,
    ).toBe(200);

    const listed = (await call(m.token, "GET", "/v1/integration-api/classes")).json().items;
    expect(listed).toContainEqual({ ...klass, learners: 1, teachers: 1 });
    expect(
      (await call(m.token, "DELETE", `/v1/integration-api/classes/${klass.id}/members/${learner.user.id}`)).json()
        .changed,
    ).toBe(true);
    expect(
      (await call(m.token, "DELETE", `/v1/integration-api/classes/${klass.id}/members/${learner.user.id}`)).json()
        .changed,
    ).toBe(false);
    // The portal's own route still works through the same service.
    expect(
      (await call(owner.token, "POST", `/v1/classes/${klass.id}/members`, { userIds: [learner.user.id] })).json(),
    ).toEqual({ added: 1 });
  });

  it("lists programmes, gives teams required trainings and ends them", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["programs:read", "requirements:read", "requirements:write", "teams:write"]);
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token);
    const program = (await call(owner.token, "POST", "/v1/programs", { title: "Einstieg" })).json().program;
    await call(owner.token, "PUT", `/v1/programs/${program.id}/blocks`, {
      blocks: [{ title: "Basis", kind: "required", minCount: null, locked: false, courseIds: [course.id] }],
    });
    expect((await call(m.token, "GET", "/v1/integration-api/programs")).json().items).toEqual([
      { id: program.id, title: "Einstieg", status: program.status, courseIds: [course.id] },
    ]);

    const team = (await call(owner.token, "POST", "/v1/teams", { name: "Lager" })).json().team;
    await call(m.token, "PUT", `/v1/integration-api/teams/${team.id}/members/${learner.user.id}`);
    const required = await call(m.token, "POST", "/v1/integration-api/requirements", {
      teamId: team.id,
      courseId: course.id,
      kind: "mandatory",
      dueDays: 14,
    });
    expect(required.statusCode, required.body).toBe(201);
    const requirement = required.json();
    expect(requirement).toMatchObject({
      teamId: team.id,
      courseId: course.id,
      kind: "mandatory",
      dueDays: 14,
      recurMonths: null,
      renewDays: 30,
    });
    const [round] = await ctx.services
      .sql`select status from training_records where requirement_id = ${requirement.id} and user_id = ${learner.user.id}`;
    expect(round).toBeDefined();
    expect(
      (
        await call(m.token, "POST", "/v1/integration-api/requirements", {
          teamId: team.id,
          courseId: course.id,
          kind: "mandatory",
        })
      ).json().error,
    ).toBe("requirement_exists");
    expect((await call(m.token, "GET", `/v1/integration-api/requirements?teamId=${team.id}`)).json().items).toEqual([
      requirement,
    ]);
    expect((await call(m.token, "DELETE", `/v1/integration-api/requirements/${requirement.id}`)).json()).toEqual({
      ok: true,
    });
    expect((await call(m.token, "DELETE", `/v1/integration-api/requirements/${requirement.id}`)).statusCode).toBe(404);
    expect((await call(m.token, "GET", "/v1/integration-api/requirements")).json().items).toEqual([]);
  });

  it("registers people for live sessions and pairs mentors with mentees", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["live:read", "live:write", "mentoring:write"]);
    const learner = await addUser(ctx.app, owner, "student");
    const trainer = await addUser(ctx.app, owner, "trainer");
    const mentor = await addUser(ctx.app, owner, "mentor");
    const session = (
      await call(trainer.token, "POST", "/v1/live-sessions", {
        title: "Willkommen",
        scheduledStart: new Date(Date.now() + 86400_000).toISOString(),
      })
    ).json().session;

    expect((await call(m.token, "GET", "/v1/integration-api/live-sessions")).json().items).toContainEqual(
      expect.objectContaining({ id: session.id, title: "Willkommen", registrations: 0 }),
    );
    const reg = await call(
      m.token,
      "PUT",
      `/v1/integration-api/live-sessions/${session.id}/attendees/${learner.user.id}`,
    );
    expect(reg.statusCode, reg.body).toBe(200);
    expect(reg.json()).toEqual({ sessionId: session.id, personId: learner.user.id, changed: true });
    expect(
      (
        await call(m.token, "PUT", `/v1/integration-api/live-sessions/${session.id}/attendees/${learner.user.id}`)
      ).json().changed,
    ).toBe(false);
    expect(
      (
        await call(m.token, "DELETE", `/v1/integration-api/live-sessions/${session.id}/attendees/${learner.user.id}`)
      ).json().changed,
    ).toBe(true);

    const pair = await call(m.token, "PUT", "/v1/integration-api/mentoring/pairs", {
      mentorId: mentor.user.id,
      menteeId: learner.user.id,
    });
    expect(pair.statusCode, pair.body).toBe(201);
    expect(pair.json()).toMatchObject({ mentorId: mentor.user.id, menteeId: learner.user.id, created: true });
    const again = await call(m.token, "PUT", "/v1/integration-api/mentoring/pairs", {
      mentorId: mentor.user.id,
      menteeId: learner.user.id,
    });
    expect(again.json()).toEqual({ ...pair.json(), created: false });
    expect(
      (
        await call(m.token, "PUT", "/v1/integration-api/mentoring/pairs", {
          mentorId: learner.user.id,
          menteeId: mentor.user.id,
        })
      ).json().error,
    ).toBe("not_a_mentor");
    const [mentee] = await ctx.services.sql<
      { roles: string[] }[]
    >`select roles from users where id = ${learner.user.id}`;
    expect(mentee!.roles).toContain("mentee");
  });

  it("refuses machines without the scope", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["people:read"]);
    expect((await call(m.token, "GET", "/v1/integration-api/classes")).statusCode).toBe(403);
    expect((await call(m.token, "POST", "/v1/integration-api/requirements", {})).statusCode).toBe(403);
    expect((await call(m.token, "PUT", "/v1/integration-api/mentoring/pairs", {})).statusCode).toBe(403);
  });
});
