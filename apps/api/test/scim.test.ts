import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import type { AuthResponse, PersonView, TeamDetail } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
const txt = new Map<string, string[]>();
beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });

/** An organisation with a proven domain and a SCIM token. */
async function organisation() {
  const org = await signup(ctx.app);
  const c = (
    await call("POST", "/v1/admin/sso/connections", org.token, {
      provider: "microsoft",
      name: "Entra",
      directoryId: randomUUID(),
      clientId: "c",
      clientSecret: "secret-1234",
    })
  ).json().connection;
  const domain = `scim-${randomBytes(4).toString("hex")}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  const created = await call("POST", "/v1/admin/scim/tokens", org.token);
  expect(created.statusCode).toBe(201);
  return { org, domain, scim: created.json().secret as string };
}

describe("SCIM provisioning", () => {
  it("round-trips enterprise employment attributes, removes them, and rejects invalid reporting lines", async () => {
    const { org, domain, scim } = await organisation();
    const extension = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";
    const manager = (await call("POST", "/scim/v2/Users", scim, { userName: `boss@${domain}` })).json();
    const email = `person@${domain}`;
    const created = await call("POST", "/scim/v2/Users", scim, {
      userName: email,
      title: "Engineer",
      [extension]: { department: "Research", employeeNumber: "E-123", manager: { value: manager.id } },
    });
    expect(created.statusCode).toBe(201);
    const person = created.json();
    expect(person).toMatchObject({
      title: "Engineer",
      [extension]: { department: "Research", employeeNumber: "E-123", manager: { value: manager.id } },
    });
    expect((await call("GET", `/scim/v2/Users/${person.id}`, scim)).json()).toMatchObject({
      title: "Engineer",
      [extension]: { manager: { value: manager.id } },
    });
    const patch = (id: string, Operations: object[]) => call("PATCH", `/scim/v2/Users/${id}`, scim, { Operations });
    expect(
      (await patch(manager.id, [{ op: "replace", path: `${extension}:manager.value`, value: person.id }])).statusCode,
    ).toBe(400);
    expect(
      (await patch(person.id, [{ op: "replace", path: `${extension}:manager`, value: "not-an-object" }])).statusCode,
    ).toBe(400);
    expect(
      (await patch(person.id, [{ op: "replace", path: `${extension}:manager.value`, value: person.id }])).statusCode,
    ).toBe(400);
    const other = await organisation();
    const foreign = (await call("POST", "/scim/v2/Users", other.scim, { userName: `boss@${other.domain}` })).json();
    expect(
      (await patch(person.id, [{ op: "replace", path: `${extension}:manager.value`, value: foreign.id }])).statusCode,
    ).toBe(400);
    const changed = (
      await patch(person.id, [
        { op: "Replace", path: `${extension}:Department`, value: "Operations" },
        { op: "remove", path: `${extension}:manager` },
        { op: "remove", path: "title" },
      ])
    ).json();
    expect(changed[extension]).toMatchObject({ department: "Operations", employeeNumber: "E-123" });
    expect(changed.title).toBeUndefined();
    expect(changed[extension].manager).toBeUndefined();
    expect((await patch(person.id, [{ op: "remove" }])).json().scimType).toBe("noTarget");
    const replacement = await call("PUT", `/scim/v2/Users/${person.id}`, scim, {
      userName: email,
      displayName: "Person",
      title: "Analyst",
    });
    expect(replacement.statusCode).toBe(200);
    const hr = (await call("GET", "/v1/admin/employment", org.token))
      .json()
      .people.find((p: { userId: string }) => p.userId === person.id);
    expect(hr).toMatchObject({
      jobTitle: "Analyst",
      department: null,
      employeeNumber: null,
      managerId: null,
      source: "scim",
    });
    expect((await call("GET", "/scim/v2/Schemas", scim)).json().Resources).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: extension })]),
    );
    expect(
      (await call("GET", "/scim/v2/ResourceTypes", scim)).json().Resources.find((r: { id: string }) => r.id === "User")
        .schemaExtensions,
    ).toEqual([{ schema: extension, required: false }]);
  });

  it("creates, finds, suspends and reactivates people", async () => {
    const { org, domain, scim } = await organisation();
    expect((await call("GET", "/scim/v2/ServiceProviderConfig")).statusCode).toBe(401);
    expect((await call("GET", "/scim/v2/ServiceProviderConfig", "scim_nope")).statusCode).toBe(401);
    expect((await call("GET", "/scim/v2/ServiceProviderConfig", scim)).json().patch).toEqual({ supported: true });

    const email = `alice@${domain}`;
    const created = await ctx.app.inject({
      method: "POST",
      url: "/scim/v2/Users",
      headers: { ...bearer(scim), "content-type": "application/scim+json" },
      payload: JSON.stringify({
        schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
        userName: email,
        externalId: "ext-alice",
        name: { givenName: "Alice", familyName: "Example" },
        active: true,
      }),
    });
    expect(created.statusCode).toBe(201);
    const alice = created.json();
    expect(alice).toMatchObject({
      userName: email,
      externalId: "ext-alice",
      active: true,
      displayName: "Alice Example",
    });
    expect((await call("POST", "/scim/v2/Users", scim, { userName: email })).json().scimType).toBe("uniqueness");
    expect((await call("POST", "/scim/v2/Users", scim, { userName: "bob@elsewhere.test" })).json().scimType).toBe(
      "invalidValue",
    );

    const found = await call("GET", `/scim/v2/Users?filter=${encodeURIComponent(`userName eq "${email}"`)}`, scim);
    expect(found.json()).toMatchObject({ totalResults: 1, Resources: [{ id: alice.id }] });
    expect(
      (await call("GET", `/scim/v2/Users?filter=${encodeURIComponent('externalId eq "nobody"')}`, scim)).json()
        .totalResults,
    ).toBe(0);

    // A required training for her team, and a session of hers.
    const group = (
      await call("POST", "/scim/v2/Groups", scim, { displayName: "Sales", members: [{ value: alice.id }] })
    ).json();
    const { course } = await draftCourse(ctx.app, org.token, "Code of conduct");
    await call("POST", `/v1/courses/${course.id}/publish`, org.token);
    await call("POST", `/v1/teams/${group.id}/requirements`, org.token, { courseId: course.id, kind: "mandatory" });
    const session = (
      await ctx.app.inject({ method: "POST", url: "/v1/auth/dev-login", payload: { tenantSlug: org.slug, email } })
    ).json() as AuthResponse;
    expect((await call("GET", "/v1/me/trainings", session.token)).json().trainings).toHaveLength(1);

    // Deactivated in the directory: suspended, signed out, the open training dropped.
    const off = await call("PATCH", `/scim/v2/Users/${alice.id}`, scim, {
      schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
      Operations: [{ op: "Replace", path: "active", value: "False" }],
    });
    expect(off.json().active).toBe(false);
    expect((await call("GET", "/v1/me/trainings", session.token)).statusCode).toBe(401);
    const people = (await call("GET", "/v1/users", org.token)).json().users as PersonView[];
    expect(people.find((p) => p.id === alice.id)?.status).toBe("suspended");
    const [record] = await ctx.services.sql<
      { status: string }[]
    >`select status from training_records where user_id = ${alice.id}`;
    expect(record!.status).toBe("dropped");
    // The account is the organisation's: she can't delete it herself.
    const [acc] = await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${alice.id}`;
    expect(acc!.accountId).toBeTruthy();

    // Active again: back in, with a new round.
    expect(
      (
        await call("PATCH", `/scim/v2/Users/${alice.id}`, scim, {
          Operations: [{ op: "replace", value: { active: true } }],
        })
      ).json().active,
    ).toBe(true);
    const again = (
      await ctx.app.inject({ method: "POST", url: "/v1/auth/dev-login", payload: { tenantSlug: org.slug, email } })
    ).json() as AuthResponse;
    expect((await call("GET", "/v1/me/trainings", again.token)).json().trainings[0].state).toBe("open");

    // DELETE suspends too.
    expect((await call("DELETE", `/scim/v2/Users/${alice.id}`, scim)).statusCode).toBe(204);
    expect((await call("GET", `/scim/v2/Users/${alice.id}`, scim)).json().active).toBe(false);
  });

  it("turns groups into teams whose members follow the directory", async () => {
    const { org, domain, scim } = await organisation();
    const mk = async (name: string) =>
      (await call("POST", "/scim/v2/Users", scim, { userName: `${name}@${domain}`, displayName: name })).json()
        .id as string;
    const [ana, ben] = [await mk("ana"), await mk("ben")];
    const group = (
      await call("POST", "/scim/v2/Groups", scim, {
        displayName: "Support",
        externalId: "grp-1",
        members: [{ value: ana }],
      })
    ).json();
    expect(group).toMatchObject({ displayName: "Support", externalId: "grp-1", members: [{ value: ana }] });
    const team = (await call("GET", `/v1/teams/${group.id}`, org.token)).json().team as TeamDetail;
    expect(team).toMatchObject({ source: "scim", people: [expect.objectContaining({ userId: ana, source: "sync" })] });

    await call("PATCH", `/scim/v2/Groups/${group.id}`, scim, {
      Operations: [{ op: "add", path: "members", value: [{ value: ben }] }],
    });
    await call("PATCH", `/scim/v2/Groups/${group.id}`, scim, {
      Operations: [{ op: "remove", path: `members[value eq "${ana}"]` }],
    });
    expect(
      (await call("GET", `/scim/v2/Groups/${group.id}`, scim)).json().members.map((m: { value: string }) => m.value),
    ).toEqual([ben]);
    expect(
      (await call("GET", `/scim/v2/Groups?filter=${encodeURIComponent('displayName eq "Support"')}`, scim)).json()
        .totalResults,
    ).toBe(1);

    expect((await call("DELETE", `/scim/v2/Groups/${group.id}`, scim)).statusCode).toBe(204);
    expect((await call("GET", `/v1/teams/${group.id}`, org.token)).statusCode).toBe(404);
    // Revoked tokens stop working.
    const tokens = (await call("GET", "/v1/admin/scim", org.token)).json().tokens;
    await call("DELETE", `/v1/admin/scim/tokens/${tokens[0].id}`, org.token);
    expect((await call("GET", "/scim/v2/Users", scim)).statusCode).toBe(401);
  });
  it("changes people with a privileged role only with a token a global administrator made", async () => {
    const { org, scim: globalToken } = await organisation();
    const admin = await addUser(ctx.app, org, "org_admin");
    const hr = await addUser(ctx.app, org, "hr");
    const accounting = await addUser(ctx.app, org, "accounting");
    const learner = await addUser(ctx.app, org, "student");
    const made = await call("POST", "/v1/admin/scim/tokens", admin.token);
    expect(made.statusCode).toBe(201);
    const adminToken = made.json().secret as string;
    const suspended = async (id: string) =>
      (await ctx.services.sql<{ s: Date | null }[]>`select suspended_at as s from users where id = ${id}`)[0]!.s;

    // As on the direct routes: an organisation administrator's token neither suspends nor changes them.
    for (const target of [hr, accounting, org]) {
      const del = await call("DELETE", `/scim/v2/Users/${target.user.id}`, adminToken);
      expect(del.statusCode, del.body).toBe(403);
      expect(
        (
          await call("PATCH", `/scim/v2/Users/${target.user.id}`, adminToken, {
            Operations: [{ op: "replace", path: "active", value: false }],
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await call("PUT", `/scim/v2/Users/${target.user.id}`, adminToken, {
            userName: target.user.email,
            displayName: "Renamed",
          })
        ).statusCode,
      ).toBe(403);
      expect(await suspended(target.user.id)).toBeNull();
    }
    expect((await call("GET", "/v1/me", hr.token)).statusCode).toBe(200);
    // Nor through a group whose team gives a role: HR stays in it, the learner joins and leaves.
    const group = (
      await call("POST", "/scim/v2/Groups", globalToken, {
        displayName: `Trainers ${randomUUID()}`,
        members: [{ value: hr.user.id }],
      })
    ).json();
    await ctx.services.sql`update teams set grants_role = 'trainer' where id = ${group.id}`;
    const members = async () =>
      (await ctx.services.sql<{ userId: string }[]>`select user_id from team_members where team_id = ${group.id}`)
        .map((m) => m.userId)
        .sort();
    expect(
      (
        await call("PUT", `/scim/v2/Groups/${group.id}`, adminToken, {
          displayName: group.displayName,
          members: [{ value: learner.user.id }],
        })
      ).statusCode,
    ).toBe(200);
    expect(await members()).toEqual([hr.user.id, learner.user.id].sort());
    expect(
      (
        await call("PATCH", `/scim/v2/Groups/${group.id}`, adminToken, {
          Operations: [{ op: "remove", path: "members" }],
        })
      ).statusCode,
    ).toBe(204);
    expect(await members()).toEqual([hr.user.id]);
    expect((await call("GET", "/v1/me", hr.token)).statusCode).toBe(200);
    // Other people it does.
    expect((await call("DELETE", `/scim/v2/Users/${learner.user.id}`, adminToken)).statusCode).toBe(204);
    expect(await suspended(learner.user.id)).not.toBeNull();
    // A global administrator's token does.
    expect((await call("DELETE", `/scim/v2/Users/${hr.user.id}`, globalToken)).statusCode).toBe(204);
    expect(await suspended(hr.user.id)).not.toBeNull();
    // The maker's rights of today count: a global administrator who lost the role makes a token of an administrator.
    await addUser(ctx.app, org, "global_admin");
    await ctx.services.sql`update users set roles = '{org_admin}' where id = ${org.user.id}`;
    expect((await call("DELETE", `/scim/v2/Users/${accounting.user.id}`, globalToken)).statusCode).toBe(403);
  });
});
