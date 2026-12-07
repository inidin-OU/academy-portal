import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { SsoConnectionView, TeamDetail, TeamSummary } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { KeyUnavailableError } from "../src/crypto/kms-errors.js";
import { F_SECRET } from "../src/modules/sso/repo.js";
import { teamsFromGroups } from "../src/modules/teams/directory.js";
import type { ConnectionRow } from "../src/modules/sso/repo.js";

// ── A fake Microsoft sign-in and Graph ──────────────────────────────────
interface FakeUser {
  id: string;
  mail: string | null;
  userPrincipalName: string;
  displayName: string;
  accountEnabled: boolean;
  jobTitle?: string | null;
  department?: string | null;
  officeLocation?: string | null;
  employeeId?: string | null;
  manager?: { id: string } | null;
}
const groups = new Map<string, FakeUser[]>();
const SECRET = "graph-secret-value-1234";
let base = "";
const graph: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const url = new URL(req.url!, "http://x");
    const json = (status: number, v: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (url.pathname.endsWith("/oauth2/v2.0/token")) {
      const form = new URLSearchParams(body);
      return form.get("client_secret") === SECRET && form.get("grant_type") === "client_credentials"
        ? json(200, { access_token: "app-token", expires_in: 3600 })
        : json(401, { error_description: "bad secret" });
    }
    if (req.headers.authorization !== "Bearer app-token") return json(401, {});
    if (url.pathname === "/v1.0/users") {
      const filter = url.searchParams.get("$filter") ?? "";
      const users = new Map([...groups.values()].flat().map((u) => [u.id, u]));
      return json(200, { value: [...users.values()].filter((u) => filter.includes(u.id)) });
    }
    if (url.pathname === "/v1.0/groups") {
      const q = /displayName:([^"]*)/.exec(url.searchParams.get("$search") ?? "")?.[1] ?? "";
      return json(200, {
        value: [...groups.keys()]
          .filter((g) => g.includes(q.toLowerCase()))
          .map((g) => ({ id: g, displayName: g, mail: null })),
      });
    }
    const m = /^\/v1\.0\/groups\/([^/]+)\/transitiveMembers\/microsoft\.graph\.user$/.exec(url.pathname);
    if (m) {
      if (m[1] === "forbidden")
        return json(403, { error: { code: "Authorization_RequestDenied", message: "Insufficient privileges" } });
      const all = groups.get(m[1]!) ?? [];
      // Two pages, like Graph does for big groups.
      const page = url.searchParams.get("page") === "2" ? all.slice(2) : all.slice(0, 2);
      return json(200, {
        value: page,
        ...(url.searchParams.get("page") !== "2" && all.length > 2
          ? { "@odata.nextLink": `${base}${url.pathname}?page=2` }
          : {}),
      });
    }
    json(404, {});
  });
});

let ctx: TestContext;
const txt = new Map<string, string[]>();
beforeAll(async () => {
  await new Promise<void>((r) => graph.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(graph.address() as AddressInfo).port}`;
  ctx = await createTestApp({ msGraph: { loginUrl: base, graphUrl: base } });
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  await ctx.close();
  graph.closeAllConnections();
  await new Promise((r) => graph.close(r));
});

const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const user = (name: string, email: string, enabled = true): FakeUser => ({
  id: randomUUID(),
  mail: email,
  userPrincipalName: email,
  displayName: name,
  accountEnabled: enabled,
});

/** An organisation with a Microsoft company sign-in and one proven domain. */
async function organisation() {
  const org = await signup(ctx.app);
  const c = (
    await call("POST", "/v1/admin/sso/connections", org.token, {
      provider: "microsoft",
      name: "Entra",
      directoryId: randomUUID(),
      clientId: "app-1",
      clientSecret: SECRET,
    })
  ).json().connection as SsoConnectionView;
  const domain = `corp-${randomBytes(4).toString("hex")}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  return { org, connection: c, domain };
}

describe("teams from Microsoft Entra groups", () => {
  it("keeps HR-owned managers before directory graph rewiring and preserves provenance", async () => {
    const { org, connection, domain } = await organisation();
    const group = `hr-owned-${randomBytes(3).toString("hex")}`;
    const manager = user("Manager", `manager@${domain}`);
    const employee = { ...user("Employee", `employee@${domain}`), department: "Research", manager: { id: manager.id } };
    groups.set(group, [employee, manager]);
    const team = (
      await call("POST", "/v1/teams", org.token, {
        name: "Research",
        directory: { connectionId: connection.id, groupId: group },
      })
    ).json().team as TeamDetail;
    const person = team.people.find((p) => p.email === employee.mail)!;
    const boss = team.people.find((p) => p.email === manager.mail)!;
    const data = async () =>
      (
        (await call("GET", "/v1/admin/employment", org.token)).json()
          .people as import("@academy/contracts").EmploymentPerson[]
      ).find((p) => p.userId === person.userId)!;
    const before = (await data()).fieldSources;
    await ctx.services
      .sql`insert into hr_connections (tenant_id, kind, credentials, credentials_hint, owned_fields, confirmed_at)
      values (${org.user.tenantId}, 'personio', '{}', 'test', '{managerId}', now())`;
    groups.set(group, [{ ...employee, manager: null, department: "Engineering" }, manager]);
    expect((await call("POST", `/v1/teams/${team.id}/sync`, org.token)).json().team.syncError).toBeNull();
    expect(await data()).toMatchObject({
      managerId: boss.userId,
      department: "Engineering",
      managedBy: { managerId: "hr" },
    });
    expect((await data()).fieldSources.managerId).toEqual(before.managerId);
    await ctx.services.sql`delete from hr_connections where tenant_id = ${org.user.tenantId}`;
    groups.set(group, [employee, manager]);
    await call("POST", `/v1/teams/${team.id}/sync`, org.token);
    expect((await data()).fieldSources.managerId).toEqual(before.managerId); // Equal edge was not cleared/recreated.
  });

  it("maps supplied employment fields and resolves reporting lines after all memberships exist", async () => {
    const { org, connection, domain } = await organisation();
    const group = `hr-${randomBytes(3).toString("hex")}`;
    const manager = user("Manager", `manager@${domain}`);
    const employee = {
      ...user("Employee", `employee@${domain}`),
      jobTitle: "Engineer",
      department: "Research",
      officeLocation: "Berlin",
      employeeId: "E-42",
      manager: { id: manager.id },
    };
    groups.set(group, [employee, manager]);
    const team = (
      await call("POST", "/v1/teams", org.token, {
        name: "Research",
        directory: { connectionId: connection.id, groupId: group },
      })
    ).json().team as TeamDetail;
    expect(team.syncError).toBeNull();
    const person = team.people.find((p) => p.email === employee.mail)!;
    const boss = team.people.find((p) => p.email === manager.mail)!;
    const data = async () =>
      (await call("GET", "/v1/admin/employment", org.token)).json().people as {
        userId: string;
        managerId: string | null;
        jobTitle: string | null;
        location: string | null;
        entryDate: string | null;
      }[];
    expect((await data()).find((p) => p.userId === person.userId)).toMatchObject({
      jobTitle: "Engineer",
      department: "Research",
      location: "Berlin",
      employeeNumber: "E-42",
      managerId: boss.userId,
      source: "entra",
    });
    await call("PATCH", `/v1/admin/employment/${person.userId}`, org.token, { entryDate: "2025-01-01" });
    // Reversal is valid as a whole, regardless of directory order. Missing fields stay intact.
    groups.set(group, [
      { ...manager, manager: { id: employee.id } },
      { ...employee, manager: null, jobTitle: null },
    ]);
    expect((await call("POST", `/v1/teams/${team.id}/sync`, org.token)).json().team.syncError).toBeNull();
    expect((await data()).find((p) => p.userId === person.userId)).toMatchObject({
      jobTitle: null,
      managerId: null,
      entryDate: "2025-01-01",
    });
    expect((await data()).find((p) => p.userId === boss.userId)!.managerId).toBe(person.userId);
    // Unresolvable identities never become cross-directory links and are visible to admins.
    groups.set(group, [{ ...employee, manager: { id: randomUUID() } }, manager]);
    expect((await call("POST", `/v1/teams/${team.id}/sync`, org.token)).json().team.syncError).toContain(
      "manager references",
    );
    expect((await data()).find((p) => p.userId === person.userId)!.managerId).toBeNull();
  });

  it("finds groups, brings in members who never signed in, and follows the group", async () => {
    const { org, connection, domain } = await organisation();
    const group = `sales-${randomBytes(3).toString("hex")}`;
    const alice = user("Alice", `alice@${domain}`);
    const dave = user("Dave", `dave@${domain}`);
    groups.set(group, [alice, user("Bob", `bob@${domain}`, false), user("Carol", "carol@elsewhere.test"), dave]);

    const found = await call(
      "GET",
      `/v1/teams/entra-groups?${new URLSearchParams({ connectionId: connection.id, q: group.slice(0, 8) })}`,
      org.token,
    );
    expect(found.json().groups).toEqual([{ id: group, displayName: group, mail: null }]);

    const created = await call("POST", "/v1/teams", org.token, {
      name: "Sales",
      directory: { connectionId: connection.id, groupId: group },
    });
    const team = created.json().team as TeamDetail;
    expect(team).toMatchObject({ source: "entra", externalId: group, syncError: null });
    // Disabled people and addresses outside the proven domains stay out.
    expect(team.people.map((p) => p.email).sort()).toEqual([`alice@${domain}`, `dave@${domain}`]);
    expect(team.people.every((p) => p.source === "sync")).toBe(true);
    const [account] = await ctx.services.sql<
      { emailVerifiedAt: Date | null }[]
    >`select email_verified_at from accounts where email = ${`alice@${domain}`}`;
    expect(account!.emailVerifiedAt).not.toBeNull();

    // They get their trainings before ever signing in.
    const { course } = await draftCourse(ctx.app, org.token, "Code of conduct");
    await call("POST", `/v1/courses/${course.id}/publish`, org.token);
    await call("POST", `/v1/teams/${team.id}/requirements`, org.token, { courseId: course.id, kind: "mandatory" });
    const open = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from training_records r join training_requirements q on q.id = r.requirement_id where q.team_id = ${team.id} and r.status = 'open'
    `;
    expect(open[0]!.n).toBe(2);

    // Alice leaves the group, Erin joins; someone added by hand stays.
    const helper = await addUser(ctx.app, org, "student");
    await call("POST", `/v1/teams/${team.id}/members`, org.token, { userIds: [helper.user.id] });
    groups.set(group, [dave, user("Erin", `erin@${domain}`)]);
    const synced = (await call("POST", `/v1/teams/${team.id}/sync`, org.token)).json().team as TeamDetail;
    expect(synced.people.map((p) => p.email).sort()).toEqual(
      [`dave@${domain}`, `erin@${domain}`, helper.user.email].sort(),
    );
    const aliceRecords = await ctx.services.sql<{ status: string }[]>`
      select r.status from training_records r join users u on u.id = r.user_id where u.email = ${`alice@${domain}`}
    `;
    expect(aliceRecords.map((r) => r.status)).toEqual(["dropped"]);
  });

  it("keeps the reason when Graph refuses", async () => {
    const { org, connection } = await organisation();
    const team = (
      await call("POST", "/v1/teams", org.token, {
        name: "Locked",
        directory: { connectionId: connection.id, groupId: "forbidden" },
      })
    ).json().team as TeamDetail;
    expect(team.syncError).toContain("GroupMember.Read.All");
    expect(team.people).toEqual([]);
  });

  it("keeps key service diagnostics out of group searches and stored team sync errors", async () => {
    const { org, connection } = await organisation();
    const keyring = ctx.services.keyring;
    const decrypt = keyring.decrypt.bind(keyring);
    const broken = vi.spyOn(keyring, "decrypt").mockImplementation((tx, tenant, field, value) => {
      if (field === F_SECRET) throw new KeyUnavailableError("the KMS answered 599 for internal-test-node");
      return decrypt(tx, tenant, field, value);
    });
    try {
      const expected = /^The directory operation could not be completed\. Reference: [0-9a-f-]{36}$/;
      const found = await call("GET", `/v1/teams/entra-groups?connectionId=${connection.id}`, org.token);
      expect(found.statusCode).toBe(502);
      expect(found.json()).toMatchObject({ error: "graph_failed", message: expect.stringMatching(expected) });
      const created = await call("POST", "/v1/teams", org.token, {
        name: "Key service unavailable",
        directory: { connectionId: connection.id, groupId: "example" },
      });
      expect(created.statusCode).toBe(201);
      const stored = await call("GET", `/v1/teams/${created.json().team.id}`, org.token);
      expect(stored.json().team.syncError).toMatch(expected);
      expect(stored.json().team.syncError).not.toBe(found.json().message);
    } finally {
      broken.mockRestore();
    }
  });

  it("keeps previously stored directory diagnostics out of both team views", async () => {
    const { org, connection } = await organisation();
    const created = await call("POST", "/v1/teams", org.token, {
      name: "Existing team",
      directory: { connectionId: connection.id, groupId: "forbidden" },
    });
    const id = created.json().team.id as string;
    await ctx.services
      .sql`update teams set sync_error = ${`old internal key service message. Reference: ${randomUUID()}`} where id = ${id}`;
    const expected = "An earlier directory synchronization failed. Run it again for a support reference.";
    const list = (await call("GET", "/v1/teams", org.token)).json().teams as TeamSummary[];
    expect(list.find((team) => team.id === id)?.syncError).toBe(expected);
    expect((await call("GET", `/v1/teams/${id}`, org.token)).json().team.syncError).toBe(expected);
  });

  it("follows the groups claim at sign-in", async () => {
    const { org, connection } = await organisation();
    const group = `ops-${randomBytes(3).toString("hex")}`;
    groups.set(group, []);
    const team = (
      await call("POST", "/v1/teams", org.token, {
        name: "Ops",
        grantsRole: "mentor",
        directory: { connectionId: connection.id, groupId: group },
      })
    ).json().team as TeamDetail;
    const person = await addUser(ctx.app, org, "student");
    const [row] = await ctx.services.sql<ConnectionRow[]>`select * from sso_connections where id = ${connection.id}`;
    expect(await teamsFromGroups(ctx.services.sql, ctx.services.redis, row!, person.user.id, ["other", group])).toBe(
      true,
    );
    const roles = async () =>
      (await ctx.services.sql<{ roles: string[] }[]>`select roles from users where id = ${person.user.id}`)[0]!.roles;
    expect(await roles()).toEqual(["student", "mentor"]);
    expect((await call("GET", `/v1/teams/${team.id}`, org.token)).json().team.people).toEqual([
      expect.objectContaining({ userId: person.user.id, source: "sync" }),
    ]);
    expect(await teamsFromGroups(ctx.services.sql, ctx.services.redis, row!, person.user.id, [])).toBe(true);
    expect(await roles()).toEqual(["student"]);
  });
});
