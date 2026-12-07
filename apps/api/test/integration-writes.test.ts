import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signedInGet, signup, type TestContext } from "./helpers.js";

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

describe("writing through the integration API (ADR 0067)", () => {
  it("creates people as learners, changes their fields by email and respects the HR system", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["people:read", "people:write"]);
    const manager = await addUser(ctx.app, owner, "student");

    const created = await call(m.token, "PUT", "/v1/integration-api/people", {
      email: `Ada@${owner.slug}.test`,
      name: "Ada Lovelace",
      jobTitle: "Analyst",
      managerEmail: manager.user.email,
    });
    expect(created.statusCode, created.body).toBe(201);
    const { person } = created.json();
    expect(created.json()).toMatchObject({
      created: true,
      invitation: null,
      person: { email: `ada@${owner.slug}.test`, status: "active", managerId: manager.user.id },
    });
    const [row] = await ctx.services.sql<
      { roles: string[]; jobTitle: string; accountId: string | null }[]
    >`select roles, job_title, account_id from users where id = ${person.id}`;
    expect(row).toMatchObject({ roles: ["student"], jobTitle: "Analyst" });
    expect(row!.accountId).not.toBeNull();
    const [logged] = await ctx.services.sql<
      { details: { machineClientId: string } }[]
    >`select details from audit_log where target = ${"user:" + person.id} and action = 'user.provisioned'`;
    expect(logged!.details.machineClientId).toBe(m.id);

    // Found again by email: an update, never a second person; roles cannot be given this way.
    const again = await call(m.token, "PUT", "/v1/integration-api/people", {
      email: `ada@${owner.slug}.test`,
      department: "Research",
    });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json()).toMatchObject({ created: false, person: { id: person.id, department: "Research" } });
    expect(
      (
        await call(m.token, "PUT", "/v1/integration-api/people", {
          email: `ada@${owner.slug}.test`,
          roles: ["org_admin"],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await call(m.token, "PUT", "/v1/integration-api/people", { email: `new@${owner.slug}.test` })).json().error,
    ).toBe("validation_failed");
    expect(
      (
        await call(m.token, "PUT", "/v1/integration-api/people", {
          email: `ada@${owner.slug}.test`,
          managerEmail: "nobody@example.test",
        })
      ).json().error,
    ).toBe("invalid_manager");

    // The HR system leads the department: a different value is refused, the same one passes.
    await ctx.services
      .sql`insert into hr_connections (tenant_id, kind, credentials, credentials_hint, owned_fields, confirmed_at)
      values (${owner.user.tenantId}, 'personio', '{}', 'test', '{department}', now())`;
    const owned = await call(m.token, "PUT", "/v1/integration-api/people", {
      email: `ada@${owner.slug}.test`,
      department: "Sales",
    });
    expect(owned.statusCode).toBe(409);
    expect(owned.json().error).toBe("field_owned_by_hr");
    expect(
      (
        await call(m.token, "PUT", "/v1/integration-api/people", {
          email: `ada@${owner.slug}.test`,
          department: "Research",
          location: "Berlin",
        })
      ).statusCode,
    ).toBe(200);

    // Read-only machines cannot write; an external learner's address is not taken over.
    const reader = await machine(owner, ["people:read"]);
    expect(
      (await call(reader.token, "PUT", "/v1/integration-api/people", { email: `x@${owner.slug}.test`, name: "X" }))
        .statusCode,
    ).toBe(403);
    await ctx.services.sql`update users set external = true where id = ${manager.user.id}`;
    expect(
      (await call(m.token, "PUT", "/v1/integration-api/people", { email: manager.user.email, jobTitle: "x" })).json()
        .error,
    ).toBe("person_external");
  });

  it("enrols people, adds and removes them from teams kept by hand, and lists teams", async () => {
    const owner = await signup(ctx.app),
      other = await signup(ctx.app);
    const m = await machine(owner, ["enrollments:write", "teams:read", "teams:write"]);
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token);

    const first = await call(m.token, "POST", "/v1/integration-api/enrollments", {
      personId: learner.user.id,
      courseId: course.id,
      dueAt: "2026-12-01T00:00:00.000Z",
    });
    expect(first.statusCode, first.body).toBe(201);
    expect(first.json()).toMatchObject({ status: "active", created: true, dueAt: "2026-12-01T00:00:00.000Z" });
    const second = await call(m.token, "POST", "/v1/integration-api/enrollments", {
      personId: learner.user.id,
      courseId: course.id,
    });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ created: false, dueAt: "2026-12-01T00:00:00.000Z" });
    const [enrolled] = await ctx.services
      .sql`select source from course_enrollments where course_id = ${course.id} and user_id = ${learner.user.id}`;
    expect(enrolled!.source).toBe("assigned");
    // Someone from another organisation is not found.
    expect(
      (await call(m.token, "POST", "/v1/integration-api/enrollments", { personId: other.user.id, courseId: course.id }))
        .statusCode,
    ).toBe(404);

    const team = (await call(owner.token, "POST", "/v1/teams", { name: "Night shift" })).json().team;
    const added = await call(m.token, "PUT", `/v1/integration-api/teams/${team.id}/members/${learner.user.id}`);
    expect(added.statusCode, added.body).toBe(200);
    expect(added.json().changed).toBe(true);
    expect(
      (await call(m.token, "PUT", `/v1/integration-api/teams/${team.id}/members/${learner.user.id}`)).json().changed,
    ).toBe(false);
    const teams = (await call(m.token, "GET", "/v1/integration-api/teams")).json().items as {
      id: string;
      source: string;
    }[];
    expect(teams).toContainEqual({ id: team.id, name: "Night shift", source: "manual", grantsRole: null });
    expect(
      (await call(m.token, "DELETE", `/v1/integration-api/teams/${team.id}/members/${learner.user.id}`)).json().changed,
    ).toBe(true);
    expect(
      (await call(m.token, "DELETE", `/v1/integration-api/teams/${team.id}/members/${learner.user.id}`)).json().changed,
    ).toBe(false);

    // A team that hands out a role, or one synced from the directory, stays with the academy.
    await ctx.services.sql`update teams set grants_role = 'trainer' where id = ${team.id}`;
    expect(
      (await call(m.token, "PUT", `/v1/integration-api/teams/${team.id}/members/${learner.user.id}`)).json().error,
    ).toBe("team_grants_role");
    await ctx.services
      .sql`update teams set grants_role = null, source = 'entra', external_id = 'group-1' where id = ${team.id}`;
    expect(
      (await call(m.token, "PUT", `/v1/integration-api/teams/${team.id}/members/${learner.user.id}`)).json().error,
    ).toBe("team_synced");
    expect(
      (
        await call(m.token, "POST", "/v1/integration-api/enrollments", {
          personId: learner.user.id,
          courseId: course.id,
          extra: 1,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("documents the write operations with their scopes", async () => {
    const doc = (await signedInGet(ctx, "/v1/openapi.json")).json() as {
      paths: Record<string, Record<string, { security?: object[] }>>;
    };
    expect(doc.paths["/v1/integration-api/people"]!.put!.security).toContainEqual({ machine: ["people:write"] });
    expect(doc.paths["/v1/integration-api/enrollments"]!.post!.security).toContainEqual({
      machine: ["enrollments:write"],
    });
    expect(doc.paths["/v1/integration-api/teams/{id}/members/{personId}"]!.delete!.security).toContainEqual({
      machine: ["teams:write"],
    });
  });
});
