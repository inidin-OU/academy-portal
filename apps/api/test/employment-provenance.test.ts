import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, EmploymentPerson, EmploymentSource, UpdateEmploymentRequest } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { updateEmployment } from "../src/modules/teams/management.js";
import { exportUserData } from "../src/compliance/privacy.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "DELETE", url: string, owner: AuthResponse, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(owner.token), ...(payload ? { payload } : {}) });
const read = async (owner: AuthResponse, id: string) =>
  ((await call("GET", "/v1/admin/employment", owner)).json().people as EmploymentPerson[]).find(
    (p) => p.userId === id,
  )!;
const write = (owner: AuthResponse, id: string, change: UpdateEmploymentRequest, source: EmploymentSource) =>
  withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) =>
    updateEmployment(tx, { tenantId: owner.user.tenantId, actorId: owner.user.id, userId: id }, change, source),
  );
async function authoritative(owner: AuthResponse) {
  await ctx.services
    .sql`insert into hr_connections (tenant_id, kind, credentials, credentials_hint, owned_fields, confirmed_at)
    values (${owner.user.tenantId}, 'personio', '{}', 'test', '{department,managerId}', now())`;
}

describe("employment field provenance", () => {
  it("preserves mixed and concurrent writers, explicit clears and history after releasing HR authority", async () => {
    const org = await signup(ctx.app);
    const person = await addUser(ctx.app, org, "student");
    const manager = await addUser(ctx.app, org, "student");
    const id = person.user.id;
    await ctx.services.sql`update users set employment_source = 'hr' where id = ${id}`;
    expect((await read(org, id)).fieldSources).toEqual({}); // Old row-level source proves no field's origin.
    await Promise.all([
      write(org, id, { jobTitle: "Engineer", employeeNumber: "0042" }, "manual"),
      write(org, id, { department: "Research" }, "scim"),
    ]);
    await write(org, id, { location: "Berlin" }, "entra");
    expect((await read(org, id)).fieldSources).toMatchObject({
      jobTitle: { source: "manual" },
      employeeNumber: { source: "manual" },
      department: { source: "scim" },
      location: { source: "entra" },
    });
    await authoritative(org);
    await write(org, id, { department: "Research", managerId: manager.user.id }, "hr");
    const before = (await read(org, id)).fieldSources;
    await write(org, id, { department: "Ignored", employeeNumber: "0043" }, "scim");
    await write(org, id, { department: "Research", jobTitle: "Architect" }, "manual");
    await write(org, id, { department: "Research", managerId: manager.user.id }, "hr");
    await write(org, id, { location: null }, "manual");
    const current = await read(org, id);
    expect(current).toMatchObject({
      department: "Research",
      employeeNumber: "0043",
      location: null,
      managedBy: { department: "hr", managerId: "hr" },
      fieldSources: {
        jobTitle: { source: "manual" },
        employeeNumber: { source: "scim" },
        location: { source: "manual" },
      },
    });
    expect(current.fieldSources.department).toEqual(before.department);
    expect(current.fieldSources.managerId).toEqual(before.managerId);
    await expect(write(org, id, { department: "Forbidden" }, "manual")).rejects.toMatchObject({
      code: "field_owned_by_hr",
    });
    const exported = await withTenant(ctx.services.sql, { tenantId: org.user.tenantId }, (tx) =>
      exportUserData(tx, org.user.tenantId, id, ctx.services.keyring),
    );
    expect(exported.profile).toMatchObject({ employmentFieldSources: current.fieldSources });
    await ctx.services.sql`update hr_connections set enabled = false where tenant_id = ${org.user.tenantId}`;
    expect(await read(org, id)).toMatchObject({ managedBy: {}, fieldSources: current.fieldSources });
    await write(org, id, { department: "Local" }, "manual");
    expect((await read(org, id)).fieldSources.department?.source).toBe("manual");
    expect((await call("DELETE", `/v1/admin/users/${manager.user.id}`, org)).statusCode).toBe(200);
    expect(await read(org, id)).toMatchObject({ managerId: null });
    expect((await read(org, id)).fieldSources).not.toHaveProperty("managerId");
    expect((await call("DELETE", `/v1/admin/users/${id}`, org)).statusCode).toBe(200);
    const [erased] = await ctx.services.sql`select employment_field_sources from users where id = ${id}`;
    expect(erased!.employmentFieldSources).toEqual({});
  });

  it("checks CSV authority in preview and before rewiring, without clearing an HR manager", async () => {
    const org = await signup(ctx.app);
    const person = await addUser(ctx.app, org, "student");
    const manager = await addUser(ctx.app, org, "student");
    await authoritative(org);
    await write(org, person.user.id, { department: "Research", managerId: manager.user.id }, "hr");
    for (const dryRun of [true, false]) {
      const result = await call("POST", "/v1/admin/employment/import", org, {
        dryRun,
        rows: [{ email: person.user.email, managerEmail: null, jobTitle: "Must not persist" }],
      });
      expect(result.statusCode).toBe(200);
      expect(result.json()).toMatchObject({ applied: false, rows: [{ error: "field_owned_by_hr" }] });
      expect(await read(org, person.user.id)).toMatchObject({ managerId: manager.user.id, jobTitle: null });
    }
    const before = (await read(org, person.user.id)).fieldSources.managerId;
    const result = await call("POST", "/v1/admin/employment/import", org, {
      dryRun: false,
      rows: [{ email: person.user.email, managerEmail: manager.user.email, jobTitle: "Allowed" }],
    });
    expect(result.json()).toMatchObject({ applied: true });
    expect(await read(org, person.user.id)).toMatchObject({
      managerId: manager.user.id,
      jobTitle: "Allowed",
      fieldSources: { managerId: before },
    });
  });
});
