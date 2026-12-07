import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { HrRunView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { bobValue } from "../src/hr/hibob.js";

let ctx: TestContext;
const txt = new Map<string, string[]>();
const servers: Server[] = [];
beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  for (const s of servers) await new Promise((resolve) => s.close(resolve));
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
async function fake(
  handler: (req: IncomingMessage, url: URL, body: string) => { status?: number; json: unknown },
): Promise<string> {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => {
      const out = handler(req, new URL(req.url!, "http://x"), body);
      res.writeHead(out.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(out.json));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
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
  const domain = `fh-${randomBytes(4).toString("hex")}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  return { org, domain };
}
const person = async (email: string) =>
  (
    await ctx.services.sql<
      {
        id: string;
        name: string;
        department: string | null;
        location: string | null;
        jobTitle: string | null;
        entryDate: string | null;
        managerId: string | null;
        employeeNumber: string | null;
      }[]
    >`
    select id, name, department, location, job_title, entry_date::text, manager_id, employee_number from users where email = ${email}`
  )[0];
async function connectAndRun(token: string, settings: object) {
  const saved = await call("PUT", "/v1/admin/hr", token, settings);
  expect(saved.statusCode, saved.body).toBe(200);
  const preview = (await call("POST", "/v1/admin/hr/preview", token)).json().run as HrRunView;
  expect(preview.status, preview.error ?? "").toBe("succeeded");
  const run = (await call("POST", "/v1/admin/hr/run", token, { previewRunId: preview.id })).json().run as HrRunView;
  expect(run.status, run.error ?? "").toBe("succeeded");
  return { preview, run, connection: saved.json().connection };
}

describe("Factorial and HiBob (ADR 0064)", () => {
  it("Factorial: API key, cursor pages, teams as departments, workplaces, today's contract; webhooks by challenge", async () => {
    const { org, domain } = await organisation();
    const employees = [
      {
        id: 10,
        first_name: "Ana",
        last_name: "Arce",
        full_name: "Ana Arce",
        email: `ana@${domain}`,
        location_id: 1,
        manager_id: null,
        company_identifier: "F-1",
        active: true,
        terminated_on: null,
        seniority_calculation_date: "2019-01-01",
      },
      {
        id: 11,
        first_name: "Bea",
        last_name: "Bosch",
        full_name: "Bea Bosch",
        email: null,
        login_email: `bea@${domain}`,
        location_id: 2,
        manager_id: 10,
        company_identifier: "F-2",
        active: true,
        terminated_on: null,
      },
      {
        id: 12,
        first_name: "Cid",
        last_name: "Cano",
        full_name: "Cid Cano",
        email: `cid@${domain}`,
        location_id: 1,
        manager_id: 10,
        company_identifier: "F-3",
        active: false,
        terminated_on: "2025-05-31",
      },
    ];
    let asked = "";
    const base = await fake((req, url) => {
      if (req.headers["x-api-key"] !== "fact-key-1") return { status: 401, json: { error: "unauthorized" } };
      const p = url.pathname.replace("/api/2026-10-01/resources/", "");
      if (p === "employees/employees") {
        asked = url.search;
        if (url.searchParams.get("limit") === "1")
          return { json: { data: employees.slice(0, 1), meta: { has_next_page: true, end_cursor: "c1" } } };
        return url.searchParams.get("after_id") === "c1"
          ? { json: { data: employees.slice(2), meta: { has_next_page: false, end_cursor: "c2" } } }
          : { json: { data: employees.slice(0, 2), meta: { has_next_page: true, end_cursor: "c1" } } };
      }
      if (p === "teams/teams")
        return {
          json: {
            data: [
              { id: 1, name: "Operations", employee_ids: [10, 11], depth: 1 },
              { id: 2, name: "Logistics", employee_ids: [11], depth: 2 },
            ],
            meta: { has_next_page: false },
          },
        };
      if (p === "locations/locations")
        return {
          json: {
            data: [
              { id: 1, name: "Madrid" },
              { id: 2, name: "Valencia" },
            ],
            meta: { has_next_page: false },
          },
        };
      if (p === "contracts/contract_versions") {
        expect(url.searchParams.get("date")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        return {
          json: {
            data: [
              { employee_id: 10, job_title: "COO", starts_on: "2019-02-01" },
              { employee_id: 11, job_title: "Planner", starts_on: "2023-03-01" },
            ],
            meta: { has_next_page: false },
          },
        };
      }
      return { status: 404, json: {} };
    });
    expect(
      (await call("PUT", "/v1/admin/hr", org.token, { kind: "factorial", clientSecret: "wrong", baseUrl: base })).json()
        .error,
    ).toBe("integration_key_invalid");
    const { preview, connection } = await connectAndRun(org.token, {
      kind: "factorial",
      clientSecret: "fact-key-1",
      baseUrl: base,
      ownedFields: ["department", "location", "jobTitle", "entryDate", "managerId", "employeeNumber"],
      fieldMappings: { employeeNumber: { by: "id", key: "company_identifier" } },
    });
    expect(preview.counts).toMatchObject({ people: 3, create: 2 });
    expect(asked).toContain("only_active=false");
    const ana = (await person(`ana@${domain}`))!;
    expect(ana).toMatchObject({
      name: "Ana Arce",
      department: "Operations",
      location: "Madrid",
      jobTitle: "COO",
      entryDate: "2019-02-01",
      employeeNumber: "F-1",
    });
    // The deepest team wins; the login email stands in when there is no company email.
    expect((await person(`bea@${domain}`))!).toMatchObject({
      department: "Logistics",
      location: "Valencia",
      jobTitle: "Planner",
      managerId: ana.id,
    });
    expect(await person(`cid@${domain}`)).toBeUndefined();

    expect(
      (await call("POST", "/v1/admin/hr/hook", org.token, { signingSecret: "factorial-challenge-1" })).statusCode,
    ).toBe(200);
    const path = new URL(connection.hookUrl).pathname;
    const hook = (challenge: string) =>
      ctx.app.inject({
        method: "POST",
        url: path,
        payload: JSON.stringify({ id: 11, first_name: "Bea" }),
        headers: { "content-type": "application/json", "x-factorial-wh-challenge": challenge },
      });
    expect((await hook("not-it")).statusCode).toBe(401);
    expect((await hook("factorial-challenge-1")).statusCode).toBe(202);
    expect((await call("GET", "/v1/admin/hr", org.token)).json().connection.webhook.pending).toBe(true);
  });

  it("HiBob: service user, one search with inactive people, readable lists, managers by id; signed webhooks", async () => {
    const { org, domain } = await organisation();
    let body: { fields?: string[]; showInactive?: boolean; humanReadable?: string } = {};
    const base = await fake((req, url, raw) => {
      if (req.headers.authorization !== `Basic ${Buffer.from("svc-1:tok-1").toString("base64")}`)
        return { status: 401, json: { error: "Unauthorized" } };
      if (url.pathname === "/v1/company/people/fields")
        return { json: [{ id: "custom_1", jsonPath: "work.custom.costCenter", name: "Cost center", type: "text" }] };
      if (url.pathname !== "/v1/people/search" || req.method !== "POST") return { status: 404, json: {} };
      body = JSON.parse(raw);
      // Slash keys with values for one, nested for the other: Bob's machine format differs by account.
      return {
        json: {
          employees: [
            {
              "/root/id": { value: "b1" },
              "/root/email": { value: `dan@${domain}` },
              "/root/firstName": { value: "Dan" },
              "/root/surname": { value: "Dahl" },
              "/work/title": { value: "1001" },
              "/work/department": { value: "7" },
              "/work/site": { value: "3" },
              "/work/employeeIdInCompany": { value: 501 },
              "/work/startDate": { value: "2021-04-01" },
              "/internal/status": { value: "Active" },
              humanReadable: {
                "/work/title": { value: "Engineer" },
                "/work/department": { value: "R&D" },
                "/work/site": { value: "Tel Aviv" },
              },
            },
            {
              root: { id: "b2", email: `eve@${domain}`, firstName: "Eve", surname: "Ek" },
              work: {
                title: "2002",
                department: "7",
                site: "3",
                reportsTo: { id: "b1", displayName: "Dan Dahl" },
                startDate: "2022-06-15",
              },
              internal: { status: "Active" },
              humanReadable: { work: { title: "Tester", department: "R&D", site: "London" } },
            },
            {
              root: { id: "b3", email: `fin@${domain}`, firstName: "Fin", surname: "Fox" },
              work: {},
              internal: { status: "Inactive", terminationDate: "2024-01-31" },
            },
          ],
        },
      };
    });
    const { preview, connection } = await connectAndRun(org.token, {
      kind: "hibob",
      clientId: "svc-1",
      clientSecret: "tok-1",
      baseUrl: base,
      ownedFields: ["department", "location", "jobTitle", "entryDate", "managerId"],
    });
    expect(body).toMatchObject({ showInactive: true, humanReadable: "APPEND" });
    expect(body.fields).toEqual(expect.arrayContaining(["root.id", "work.department", "internal.status"]));
    expect(preview.counts).toMatchObject({ people: 3, create: 2 });
    const dan = (await person(`dan@${domain}`))!;
    expect(dan).toMatchObject({
      name: "Dan Dahl",
      department: "R&D",
      location: "Tel Aviv",
      jobTitle: "Engineer",
      entryDate: "2021-04-01",
    });
    expect((await person(`eve@${domain}`))!).toMatchObject({
      location: "London",
      jobTitle: "Tester",
      managerId: dan.id,
    });
    expect(await person(`fin@${domain}`)).toBeUndefined();
    expect(
      ((await call("GET", "/v1/admin/hr/fields", org.token)).json().fields as { id: string }[]).map((f) => f.id),
    ).toEqual(["work.custom.costCenter"]);

    const secret = "bob-webhook-secret-1";
    expect((await call("POST", "/v1/admin/hr/hook", org.token, { signingSecret: secret })).statusCode).toBe(200);
    const raw = JSON.stringify({ type: "employee.updated", data: { employeeId: "b2" } });
    const hook = (sig: string) =>
      ctx.app.inject({
        method: "POST",
        url: new URL(connection.hookUrl).pathname,
        payload: raw,
        headers: { "content-type": "application/json", "bob-signature": sig },
      });
    expect((await hook(createHmac("sha512", "other").update(raw).digest("base64"))).statusCode).toBe(401);
    expect((await hook(createHmac("sha512", secret).update(raw).digest("base64"))).statusCode).toBe(202);
  });

  it("reads Bob values in both formats", () => {
    expect(
      bobValue(
        { "/work/site": { value: "3" }, humanReadable: { "/work/site": { value: "Berlin" } } },
        "work.site",
        true,
      ),
    ).toBe("Berlin");
    expect(bobValue({ work: { site: "3" } }, "work.site", true)).toBe("3");
    expect(bobValue({ work: { reportsTo: { id: "x" } } }, "work.reportsTo")).toEqual({ id: "x" });
  });
});
