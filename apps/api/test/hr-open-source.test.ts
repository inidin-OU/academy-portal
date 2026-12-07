// Open-source HR systems (ADR 0060): Frappe HRMS and Odoo. Horilla and OrangeHRM are in
// hr-open-source-tokens.test.ts; the fake systems and helpers in hr-open-source-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import type { HrRunView } from "@academy/contracts";
import { createTestApp, type TestContext } from "./helpers.js";
import { hrFixtures } from "./hr-open-source-fixtures.js";

let ctx: TestContext;
const { txt, servers, fake, call, organisation, person, connectAndRun } = hrFixtures(() => ctx);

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

describe("open-source HR systems (ADR 0060)", () => {
  it("Frappe HRMS: employees of every status, department names, managers; signed webhooks ask for a run", async () => {
    const { org, domain } = await organisation();
    const employees = [
      {
        name: "HR-EMP-001",
        first_name: "Ada",
        last_name: "Lovelace",
        employee_name: "Ada Lovelace",
        status: "Active",
        prefered_email: `ada@${domain}`,
        department: "Research - AC",
        designation: "Engineer",
        branch: "Berlin",
        date_of_joining: "2023-04-01",
        relieving_date: null,
        reports_to: null,
        badge: "7",
      },
      {
        name: "HR-EMP-002",
        first_name: "Bo",
        last_name: "Brandt",
        employee_name: "Bo Brandt",
        status: "Active",
        company_email: `bo@${domain}`,
        department: "Research - AC",
        designation: "Analyst",
        branch: "Hamburg",
        date_of_joining: "2024-01-15",
        relieving_date: null,
        reports_to: "HR-EMP-001",
        badge: "8",
      },
      {
        name: "HR-EMP-003",
        first_name: "Cy",
        last_name: "Clark",
        employee_name: "Cy Clark",
        status: "Left",
        company_email: `cy@${domain}`,
        department: null,
        designation: null,
        branch: null,
        date_of_joining: "2020-01-01",
        relieving_date: "2024-12-31",
        reports_to: null,
        badge: "9",
      },
    ];
    let asked: string[] = [];
    const base = await fake((req, url) => {
      if (req.headers.authorization !== "token key-1:secret-1")
        return { status: 401, json: { message: "Invalid credentials" } };
      if (url.pathname === "/api/method/frappe.auth.get_logged_user") return { json: { message: "sync@example.com" } };
      if (url.pathname === "/api/resource/Employee") {
        asked = JSON.parse(url.searchParams.get("fields") ?? "[]");
        const start = Number(url.searchParams.get("limit_start") ?? 0);
        const size = Number(url.searchParams.get("limit_page_length") ?? 20);
        return {
          json: {
            data: employees
              .slice(start, start + size)
              .map((e) => Object.fromEntries(asked.map((f) => [f, (e as Record<string, unknown>)[f] ?? null]))),
          },
        };
      }
      if (url.pathname === "/api/resource/Department")
        return { json: { data: [{ name: "Research - AC", department_name: "Research" }] } };
      return undefined;
    });
    expect(
      (await call("PUT", "/v1/admin/hr", org.token, { kind: "frappe", clientId: "key-1", clientSecret: "secret-1" }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await call("PUT", "/v1/admin/hr", org.token, {
          kind: "frappe",
          clientId: "key-1",
          clientSecret: "wrong",
          baseUrl: base,
        })
      ).json().error,
    ).toBe("integration_key_invalid");
    const run = await connectAndRun(org.token, {
      kind: "frappe",
      clientId: "key-1",
      clientSecret: "secret-1",
      baseUrl: base,
      ownedFields: ["department", "location", "jobTitle", "entryDate", "managerId", "employeeNumber"],
      fieldMappings: { employeeNumber: { by: "id", key: "badge" } },
    });
    expect(run).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    expect(asked).toContain("badge");
    const ada = (await person(`ada@${domain}`))!;
    expect(ada).toMatchObject({
      name: "Ada Lovelace",
      department: "Research",
      location: "Berlin",
      jobTitle: "Engineer",
      entryDate: "2023-04-01",
      employeeNumber: "7",
    });
    expect((await person(`bo@${domain}`))!.managerId).toBe(ada.id);
    expect(await person(`cy@${domain}`)).toBeUndefined();

    // Webhooks: Frappe's secret (no company id); a wrong signature is refused, a right one queues a run.
    const settings = (await call("GET", "/v1/admin/hr", org.token)).json().connection;
    expect(settings.hookUrl).toContain("/v1/hr/hooks/");
    expect(
      (await call("POST", "/v1/admin/hr/hook", org.token, { signingSecret: "frappe-secret-123" })).statusCode,
    ).toBe(200);
    const raw = JSON.stringify({ doctype: "Employee", name: "HR-EMP-002" });
    const hook = (signature: string) =>
      ctx.app.inject({
        method: "POST",
        url: new URL(settings.hookUrl).pathname,
        payload: raw,
        headers: { "content-type": "application/json", "x-frappe-webhook-signature": signature },
      });
    expect((await hook(createHmac("sha256", "wrong").update(raw).digest("base64"))).statusCode).toBe(401);
    expect((await hook(createHmac("sha256", "frappe-secret-123").update(raw).digest("base64"))).statusCode).toBe(202);
    expect((await call("GET", "/v1/admin/hr", org.token)).json().connection.webhook.pending).toBe(true);
  });

  it("Odoo: JSON-RPC for Odoo 18 and JSON-2 for Odoo 19, archived employees as leavers", async () => {
    const records = (domain: string) => [
      {
        id: 1,
        name: "Dana Diaz",
        work_email: `dana@${domain}`,
        job_title: "Head of Ops",
        job_id: false,
        department_id: [5, "Operations"],
        work_location_id: [2, "Lyon"],
        parent_id: false,
        active: true,
        departure_date: false,
        first_contract_date: "2022-09-01",
      },
      {
        id: 2,
        name: "Eli Ernst",
        work_email: `eli@${domain}`,
        job_title: false,
        job_id: [3, "Planner"],
        department_id: [5, "Operations"],
        work_location_id: false,
        parent_id: [1, "Dana Diaz"],
        active: true,
        departure_date: false,
        first_contract_date: false,
      },
      {
        id: 3,
        name: "Fay Frost",
        work_email: `fay@${domain}`,
        job_title: "Clerk",
        job_id: false,
        department_id: false,
        work_location_id: false,
        parent_id: false,
        active: false,
        departure_date: "2025-03-31",
        first_contract_date: false,
      },
    ];
    const fields = {
      name: { string: "Name", type: "char" },
      work_email: { string: "Work Email", type: "char" },
      job_title: { string: "Job Title", type: "char" },
      job_id: { string: "Job Position", type: "many2one" },
      department_id: { string: "Department", type: "many2one" },
      work_location_id: { string: "Work Location", type: "many2one" },
      parent_id: { string: "Manager", type: "many2one" },
      active: { string: "Active", type: "boolean" },
      departure_date: { string: "Departure Date", type: "date" },
      first_contract_date: { string: "First Contract", type: "date" },
    };
    const searchRead = (
      domain: string,
      kwargs: { fields?: string[]; context?: { active_test?: boolean }; limit?: number; offset?: number },
    ) => {
      const all = records(domain).filter((r) => r.active || kwargs.context?.active_test === false);
      return all
        .slice(kwargs.offset ?? 0, (kwargs.offset ?? 0) + (kwargs.limit ?? 80))
        .map((r) =>
          Object.fromEntries(["id", ...(kwargs.fields ?? [])].map((f) => [f, (r as Record<string, unknown>)[f]])),
        );
    };

    // Odoo 18: no JSON-2, JSON-RPC with login and key.
    const a = await organisation();
    const rpc = await fake((req, url, body) => {
      if (url.pathname !== "/jsonrpc") return undefined;
      const { params } = JSON.parse(body) as { params: { service: string; method: string; args: unknown[] } };
      if (params.service === "common" && params.method === "authenticate")
        return {
          json: {
            jsonrpc: "2.0",
            id: 1,
            result: params.args[0] === "hr" && params.args[1] === "sync" && params.args[2] === "key-18" ? 7 : false,
          },
        };
      const [db, uid, key, model, method, , kwargs] = params.args as [
        string,
        number,
        string,
        string,
        string,
        unknown[],
        Record<string, never>,
      ];
      if (db !== "hr" || uid !== 7 || key !== "key-18" || model !== "hr.employee")
        return { json: { jsonrpc: "2.0", id: 1, error: { message: "Access Denied" } } };
      if (method === "fields_get") return { json: { jsonrpc: "2.0", id: 1, result: fields } };
      return { json: { jsonrpc: "2.0", id: 1, result: searchRead(a.domain, kwargs) } };
    });
    expect(
      (
        await call("PUT", "/v1/admin/hr", a.org.token, {
          kind: "odoo",
          clientId: "sync",
          clientSecret: "key-18",
          baseUrl: rpc,
        })
      ).statusCode,
    ).toBe(400);
    const run = await connectAndRun(a.org.token, {
      kind: "odoo",
      clientId: "sync",
      clientSecret: "key-18",
      baseUrl: rpc,
      database: "hr",
    });
    expect(run).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    const dana = (await person(`dana@${a.domain}`))!;
    expect(dana).toMatchObject({
      department: "Operations",
      location: "Lyon",
      jobTitle: "Head of Ops",
      entryDate: "2022-09-01",
    });
    expect((await person(`eli@${a.domain}`))!).toMatchObject({ jobTitle: "Planner", managerId: dana.id });
    expect(await person(`fay@${a.domain}`)).toBeUndefined();

    // Odoo 19: JSON-2 with the key as bearer and the database header.
    const b = await organisation();
    const json2 = await fake((req, url, body) => {
      if (!url.pathname.startsWith("/json/2/hr.employee/")) return undefined;
      if (req.headers.authorization !== "bearer key-19" || req.headers["x-odoo-database"] !== "hr19")
        return { status: 401, json: { name: "odoo.exceptions.AccessDenied", message: "Invalid apikey" } };
      const method = url.pathname.split("/").pop();
      if (method === "search_count") return { json: 3 };
      if (method === "fields_get") return { json: fields };
      return { json: searchRead(b.domain, JSON.parse(body)) };
    });
    const saved = await call("PUT", "/v1/admin/hr", b.org.token, {
      kind: "odoo",
      clientId: "anyone",
      clientSecret: "key-19",
      baseUrl: json2,
      database: "hr19",
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const preview = (await call("POST", "/v1/admin/hr/preview", b.org.token)).json().run as HrRunView;
    expect(preview).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
  });
});
