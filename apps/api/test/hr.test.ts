import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { HrRunItemView, HrRunView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let server: Server;
let base: string;
const txt = new Map<string, string[]>();

/** A small Personio: persons, their employments, departments and workplaces. */
interface FakePerson {
  id: string;
  email: string;
  first: string;
  last: string;
  status: "ACTIVE" | "INACTIVE";
  department: string;
  supervisor: string | null;
  end: string | null;
  number?: string;
}
const personio = { people: [] as FakePerson[], tokens: 0, secret: "s3cret" };
const departments = [
  { id: "d1", name: "Research" },
  { id: "d2", name: "Sales" },
];

beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://x");
      const json = (status: number, v: unknown) => {
        res.statusCode = status;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(v));
      };
      if (url.pathname === "/v2/auth/token") {
        const form = new URLSearchParams(body);
        if (form.get("client_secret") !== personio.secret) return json(401, { error: "invalid_client" });
        personio.tokens++;
        return json(200, { access_token: "tok", token_type: "Bearer", expires_in: 86400 });
      }
      if (req.headers.authorization !== "Bearer tok") return json(401, { error: "unauthorized" });
      if (url.pathname === "/v2/persons") {
        // Two per page, to follow the cursor.
        const start = Number(url.searchParams.get("cursor") ?? 0);
        const page = personio.people.slice(start, start + 2);
        const next =
          start + 2 < personio.people.length ? { next: { href: `/v2/persons?limit=50&cursor=${start + 2}` } } : {};
        return json(200, {
          _data: page.map((p) => ({
            id: p.id,
            email: p.email,
            first_name: p.first,
            last_name: p.last,
            status: p.status,
            custom_attributes: [
              {
                id: "staff-number",
                global_id: "staff_number",
                label: "Staff number",
                type: "STRING",
                value: p.number ?? "",
              },
            ],
          })),
          _meta: { links: { self: { href: req.url }, ...next } },
        });
      }
      const m = /^\/v2\/persons\/([^/]+)\/employments$/.exec(url.pathname);
      if (m) {
        const p = personio.people.find((x) => x.id === decodeURIComponent(m[1]!));
        if (!p) return json(404, { error: "not found" });
        return json(200, {
          _data: [
            {
              id: `e-${p.id}`,
              status: p.status,
              employment_start_date: "2024-03-01",
              employment_end_date: p.end,
              supervisor: p.supervisor ? { id: p.supervisor } : null,
              office: { id: "w1" },
              position: { title: "Engineer" },
              org_units: [{ type: "department", id: departments.find((d) => d.name === p.department)!.id }],
            },
          ],
          _meta: { links: {} },
        });
      }
      if (url.pathname === "/v2/org-units")
        return json(200, {
          _data: departments.map((d) => ({ ...d, type: "department", create_time: "2024-01-01" })),
          _meta: { links: {} },
        });
      if (url.pathname === "/v2/workplaces")
        return json(200, { _data: [{ id: "w1", name: "Berlin" }], _meta: { links: {} } });
      json(404, { error: "unknown" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

/** An organisation with a proven domain (people of other domains are not created). */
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
  const domain = `hr-${randomBytes(4).toString("hex")}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  return { org, domain };
}

const items = async (token: string, run: HrRunView): Promise<HrRunItemView[]> =>
  (await call("GET", `/v1/admin/hr/runs/${run.id}/items`, token)).json().items;
const person = async (email: string) =>
  (
    await ctx.services.sql<
      {
        id: string;
        department: string | null;
        location: string | null;
        jobTitle: string | null;
        entryDate: string | null;
        managerId: string | null;
        suspendedAt: Date | null;
        employmentSource: string;
      }[]
    >`
    select id, department, location, job_title, entry_date::text, manager_id, suspended_at, employment_source from users where email = ${email}
  `
  )[0];

describe("HR system (Personio)", () => {
  it("saves source mappings and a local schedule, and lists attribute definitions without values", async () => {
    const { org, domain } = await organisation();
    personio.people = [
      {
        id: "mapped",
        email: `new@${domain}`,
        first: "New",
        last: "Person",
        status: "ACTIVE",
        department: "Research",
        supervisor: null,
        end: null,
        number: "00042",
      },
    ];
    const invalid = await call("PUT", "/v1/admin/hr", org.token, {
      kind: "personio",
      syncTimeZone: "Mars/Olympus",
      baseUrl: base,
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error).toBe("hr_timezone_invalid");
    const settings = {
      kind: "personio",
      clientId: "mapping-client",
      clientSecret: personio.secret,
      baseUrl: base,
      syncTimeZone: "Europe/Berlin",
      ownedFields: ["department", "employeeNumber"],
      fieldMappings: { employeeNumber: { by: "id", key: "staff-number" } },
    };
    // No zone chosen: the organisation's, as it is when the connection is saved (ADR 0535), not UTC.
    await ctx.services.sql`update tenants set time_zone = 'Asia/Tokyo' where id = ${org.user.tenantId}`;
    const automatic = await call("PUT", "/v1/admin/hr", org.token, { ...settings, syncTimeZone: "" });
    expect(automatic.statusCode, automatic.body).toBe(200);
    expect(automatic.json().connection.syncTimeZone).toBe("Asia/Tokyo");
    const saved = await call("PUT", "/v1/admin/hr", org.token, settings);
    expect(saved.statusCode).toBe(200);
    expect(saved.json().connection).toMatchObject({
      syncTimeZone: "Europe/Berlin",
      fieldMappings: settings.fieldMappings,
    });
    const fields = await call("GET", "/v1/admin/hr/fields", org.token);
    expect(fields.json().fields).toEqual([
      { id: "staff-number", globalId: "staff_number", label: "Staff number", type: "STRING" },
    ]);
    expect(fields.body).not.toContain("00042");
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run;
    const run = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json().run;
    expect(run.status).toBe("succeeded");
    const [mapped] = await ctx.services.sql`select employee_number from users where email = ${`new@${domain}`}`;
    expect(mapped!.employeeNumber).toBe("00042");
  });

  it("previews, then creates and updates people, follows departments, and suspends who left", async () => {
    const { org, domain } = await organisation();
    const alice = `alice@${domain}`;
    const bob = `bob@${domain}`;
    personio.people = [
      {
        id: "p1",
        email: alice,
        first: "Alice",
        last: "A",
        status: "ACTIVE",
        department: "Research",
        supervisor: null,
        end: null,
      },
      {
        id: "p2",
        email: bob,
        first: "Bob",
        last: "B",
        status: "ACTIVE",
        department: "Research",
        supervisor: "p1",
        end: null,
      },
      {
        id: "p3",
        email: "carol@elsewhere.test",
        first: "Carol",
        last: "C",
        status: "ACTIVE",
        department: "Sales",
        supervisor: null,
        end: null,
      },
    ];
    expect(
      (
        await call("PUT", "/v1/admin/hr", org.token, {
          kind: "personio",
          clientId: "client-1234",
          clientSecret: "wrong",
          baseUrl: base,
        })
      ).statusCode,
    ).toBe(400);
    const saved = await call("PUT", "/v1/admin/hr", org.token, {
      kind: "personio",
      clientId: "client-1234",
      clientSecret: personio.secret,
      baseUrl: base,
      teamsFrom: "department",
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().connection).toMatchObject({ kind: "personio", confirmedAt: null, teamsFrom: "department" });
    expect(JSON.stringify(saved.json())).not.toContain(personio.secret);

    // Preview: nothing is written.
    const preview: HrRunView = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run;
    expect(preview).toMatchObject({ mode: "preview", status: "succeeded", counts: { people: 3, create: 2, skip: 1 } });
    expect((await items(org.token, preview)).find((i) => i.email === "carol@elsewhere.test")).toMatchObject({
      action: "skip",
      message: "domain_not_proven",
    });
    expect(await person(alice)).toBeUndefined();

    const run: HrRunView = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json().run;
    expect(run.error).toBeNull();
    expect(run).toMatchObject({ mode: "apply", status: "succeeded", counts: { create: 2 } });
    const a = (await person(alice))!;
    const b = (await person(bob))!;
    expect(a).toMatchObject({
      department: "Research",
      location: "Berlin",
      jobTitle: "Engineer",
      entryDate: "2024-03-01",
      employmentSource: "hr",
    });
    expect(b.managerId).toBe(a.id);
    expect((await call("GET", "/v1/admin/hr", org.token)).json().connection.confirmedAt).not.toBeNull();
    const teams = (await call("GET", "/v1/teams", org.token)).json().teams as {
      id: string;
      name: string;
      source: string;
    }[];
    const research = teams.find((t) => t.name === "Research" && t.source === "hr")!;
    expect(research).toBeDefined();
    const members = () =>
      call("GET", `/v1/teams/${research.id}`, org.token).then((r) =>
        (r.json().team.people as { userId: string }[]).map((m) => m.userId),
      );
    expect((await members()).sort()).toEqual([a.id, b.id].sort());

    // The HR system leads these fields: a different value by hand is refused.
    const manual = await call("PATCH", `/v1/admin/employment/${a.id}`, org.token, { department: "Marketing" });
    expect(manual.statusCode).toBe(409);
    expect(manual.json().error).toBe("field_owned_by_hr");
    // No employee-number source was selected: that field remains writable elsewhere.
    expect(
      (await call("PATCH", `/v1/admin/employment/${a.id}`, org.token, { employeeNumber: "manual-42" })).statusCode,
    ).toBe(200);

    // Bob left, Alice moved: Bob is suspended and leaves the team, Alice's department follows.
    personio.people[1] = { ...personio.people[1]!, status: "INACTIVE", end: "2025-01-31" };
    personio.people[0] = { ...personio.people[0]!, department: "Sales" };
    const second: HrRunView = (await call("POST", "/v1/admin/hr/run", org.token)).json().run;
    expect(second.counts).toMatchObject({ deactivate: 1, update: 1 });
    expect((await person(bob))!.suspendedAt).not.toBeNull();
    expect((await person(alice))!.department).toBe("Sales");
    expect(await members()).toEqual([]);

    // Bob is back in the HR system as active: the sync reactivates whom it suspended.
    personio.people[1] = { ...personio.people[1]!, status: "ACTIVE", end: null };
    await call("POST", "/v1/admin/hr/run", org.token);
    expect((await person(bob))!.suspendedAt).toBeNull();

    // Someone no longer in the HR system is suspended after two runs without them.
    personio.people = personio.people.filter((p) => p.id !== "p2");
    await call("POST", "/v1/admin/hr/run", org.token);
    expect((await person(bob))!.suspendedAt).toBeNull();
    await call("POST", "/v1/admin/hr/run", org.token);
    expect((await person(bob))!.suspendedAt).not.toBeNull();

    // Saving a connection (including credentials) invalidates previous confirmation and previews.
    const changed = await call("PUT", "/v1/admin/hr", org.token, { kind: "personio", baseUrl: base });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().connection).toMatchObject({ revision: 2, confirmedAt: null });
    expect((await call("POST", "/v1/admin/hr/run", org.token)).statusCode).toBe(409);
    expect((await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).statusCode).toBe(409);
  });

  it("starts runs from its webhook address and keeps organisations apart", async () => {
    const { org, domain } = await organisation();
    personio.people = [
      {
        id: "q1",
        email: `dora@${domain}`,
        first: "Dora",
        last: "D",
        status: "ACTIVE",
        department: "Research",
        supervisor: null,
        end: null,
      },
    ];
    await call("PUT", "/v1/admin/hr", org.token, {
      kind: "personio",
      clientId: "client-5678",
      clientSecret: personio.secret,
      baseUrl: base,
    });
    // Not confirmed yet: the webhook does nothing.
    const signingSecret = "a".repeat(64);
    const hook = (await call("POST", "/v1/admin/hr/hook", org.token, { companyId: "123", signingSecret })).json()
      .connection.hookUrl as string;
    const path = new URL(hook).pathname;
    const payload = JSON.stringify({
      company_id: "123",
      event_name: "person.updated",
      occurred_at: new Date().toISOString(),
      payload: { person: { id: "q1" } },
    });
    const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const signature = createHmac("sha256", signingSecret)
      .update(stamp + "." + payload)
      .digest("hex");
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: path,
          payload,
          headers: {
            "content-type": "application/json",
            "x-personio-webhook-timestamp": stamp,
            "x-personio-webhook-signature": signature,
          },
        })
      ).statusCode,
    ).toBe(202);
    expect((await call("GET", "/v1/admin/hr", org.token)).json().runs).toHaveLength(0);
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run;
    await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id });
    expect(await person(`dora@${domain}`)).toBeDefined();
    expect((await call("GET", "/v1/admin/hr", org.token)).json().connection.webhook.pending).toBe(false);
    expect(
      (await ctx.app.inject({ method: "POST", url: `/v1/hr/hooks/${randomUUID()}`, payload: {} })).statusCode,
    ).toBe(401);

    const other = await signup(ctx.app);
    expect((await call("GET", "/v1/admin/hr", other.token)).json()).toMatchObject({ connection: null, runs: [] });
    const runId = (await call("GET", "/v1/admin/hr", org.token)).json().runs[0].id;
    expect((await call("GET", `/v1/admin/hr/runs/${runId}/items`, other.token)).statusCode).toBe(404);
    expect((await call("DELETE", "/v1/admin/hr", other.token)).statusCode).toBe(404);
  });
});
