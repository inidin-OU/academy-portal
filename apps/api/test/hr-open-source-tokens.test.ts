// Open-source HR systems, continued (ADR 0060): Horilla (JWT sign-in) and OrangeHRM (OAuth with PKCE). Its own
// file to keep hr-open-source.test.ts small; each test sets up its own organisation (fixtures in hr-open-source-fixtures.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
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
  it("Horilla: JWT sign-in, paginated list, work information with the reporting manager", async () => {
    const { org, domain } = await organisation();
    const people = [
      {
        id: 11,
        employee_first_name: "Gil",
        employee_last_name: "Grey",
        email: `gil.private@example.com`,
        badge_id: "PEP01",
        is_active: true,
        employee_work_info_id: "101",
      },
      {
        id: 12,
        employee_first_name: "Hana",
        employee_last_name: "Holm",
        email: `hana@${domain}`,
        badge_id: "PEP02",
        is_active: true,
        employee_work_info_id: "102",
      },
    ];
    const work: Record<string, object> = {
      "101": {
        email: `gil@${domain}`,
        department_name: "Support",
        job_position_name: "Lead",
        location: "Vienna",
        date_joining: "2021-06-01",
        reporting_manager_id: null,
      },
      "102": {
        email: null,
        department_name: "Support",
        job_position_name: "Agent",
        location: "Graz",
        date_joining: "2024-02-01",
        reporting_manager_id: 11,
      },
    };
    const base = await fake((req, url, body) => {
      if (url.pathname === "/api/auth/login/") {
        const { username, password } = JSON.parse(body);
        return username === "sync" && password === "pw"
          ? { json: { access: "jwt-1", employee: { id: 1 } } }
          : { status: 401, json: { error: "Invalid credentials" } };
      }
      if (req.headers.authorization !== "Bearer jwt-1")
        return { status: 401, json: { detail: "Authentication credentials were not provided." } };
      if (url.pathname === "/api/employee/list/employees/") {
        const page = Number(url.searchParams.get("page") ?? 1);
        return {
          json: {
            count: 2,
            next: page === 1 ? `http://${req.headers.host}/api/employee/list/employees/?page=2` : null,
            previous: null,
            results: [people[page - 1]].map((p) => ({ id: p!.id, employee_work_info_id: p!.employee_work_info_id })),
          },
        };
      }
      const e = url.pathname.match(/^\/api\/employee\/employees\/(\d+)\/$/);
      if (e) return { json: people.find((p) => p.id === Number(e[1])) };
      const w = url.pathname.match(/^\/api\/employee\/employee-work-information\/(\d+)\/$/);
      if (w) return { json: work[w[1]!] };
      return undefined;
    });
    const run = await connectAndRun(org.token, {
      kind: "horilla",
      clientId: "sync",
      clientSecret: "pw",
      baseUrl: base,
      ownedFields: ["department", "location", "jobTitle", "entryDate", "managerId", "employeeNumber"],
      fieldMappings: { employeeNumber: { by: "id", key: "badge_id" } },
    });
    expect(run).toMatchObject({ status: "succeeded", counts: { people: 2, create: 2 } });
    const gil = (await person(`gil@${domain}`))!;
    expect(gil).toMatchObject({
      department: "Support",
      location: "Vienna",
      jobTitle: "Lead",
      entryDate: "2021-06-01",
      employeeNumber: "PEP01",
    });
    expect((await person(`hana@${domain}`))!.managerId).toBe(gil.id);
  });

  it("OrangeHRM: access allowed once with PKCE, refresh tokens rotated, current and past employees", async () => {
    const { org, domain } = await organisation();
    let refresh = "";
    let verifier = "";
    const base = await fake((req, url, body) => {
      if (url.pathname === "/oauth2/token") {
        const form = new URLSearchParams(body);
        if (form.get("client_id") !== "ohrm" || form.get("client_secret") !== "ohrm-secret")
          return { status: 401, json: { error: "invalid_client" } };
        if (form.get("grant_type") === "authorization_code") {
          const challenge = createHash("sha256")
            .update(form.get("code_verifier") ?? "")
            .digest("base64url");
          if (form.get("code") !== "the-code" || challenge !== verifier)
            return { status: 400, json: { error: "invalid_grant" } };
        } else if (form.get("grant_type") !== "refresh_token" || form.get("refresh_token") !== refresh)
          return { status: 400, json: { error: "invalid_grant" } };
        refresh = `r-${randomBytes(4).toString("hex")}`;
        return { json: { access_token: "a-1", refresh_token: refresh, expires_in: 3600 } };
      }
      if (req.headers.authorization !== "Bearer a-1")
        return { status: 401, json: { error: { message: "Unauthorized" } } };
      if (url.pathname === "/api/v2/pim/employees") {
        expect(url.searchParams.get("includeEmployees")).toBe("currentAndPast");
        return {
          json: {
            data: [
              {
                empNumber: 1,
                firstName: "Ian",
                lastName: "Ito",
                employeeId: "0001",
                terminationId: null,
                jobTitle: { title: "CTO" },
                subunit: { name: "Engineering" },
                supervisors: [],
              },
              {
                empNumber: 2,
                firstName: "Jo",
                lastName: "Jung",
                employeeId: "0002",
                terminationId: null,
                jobTitle: { title: "Developer" },
                subunit: { name: "Engineering" },
                supervisors: [{ empNumber: 1 }],
              },
              {
                empNumber: 3,
                firstName: "Kai",
                lastName: "Kern",
                employeeId: "0003",
                terminationId: 4,
                jobTitle: null,
                subunit: null,
                supervisors: [],
              },
            ],
            meta: { total: 3 },
          },
        };
      }
      const job = url.pathname.match(/^\/api\/v2\/pim\/employees\/(\d)\/job-details$/);
      if (job)
        return {
          json: {
            data: {
              joinedDate: "2019-05-01",
              location: { name: "Munich" },
              employeeTerminationRecord: job[1] === "3" ? { id: 4, date: "2023-08-31" } : null,
            },
          },
        };
      const contact = url.pathname.match(/^\/api\/v2\/pim\/employee\/(\d)\/contact-details$/);
      if (contact)
        return {
          json: { data: { workEmail: `${["", "ian", "jo", "kai"][Number(contact[1])]}@${domain}`, otherEmail: null } },
        };
      return undefined;
    });
    // Saved without a check: OrangeHRM needs the administrator's consent first.
    const saved = await call("PUT", "/v1/admin/hr", org.token, {
      kind: "orangehrm",
      clientId: "ohrm",
      clientSecret: "ohrm-secret",
      baseUrl: base,
    });
    expect(saved.json().connection).toMatchObject({
      kind: "orangehrm",
      needsAuthorization: true,
      oauthRedirectUrl: expect.stringContaining("/v1/hr/oauth/callback"),
    });
    expect((await call("POST", "/v1/admin/hr/preview", org.token)).json().run.status).toBe("failed");

    const start = new URL((await call("POST", "/v1/admin/hr/oauth/start", org.token)).json().url);
    expect(start.pathname).toBe("/oauth2/authorize");
    expect(start.searchParams.get("code_challenge_method")).toBe("S256");
    verifier = start.searchParams.get("code_challenge")!;
    const state = start.searchParams.get("state")!;
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/hr/oauth/callback?code=the-code&state=wrong` })).headers
        .location,
    ).toContain("hr=authorization_failed");
    const back = await ctx.app.inject({
      method: "GET",
      url: `/v1/hr/oauth/callback?code=the-code&state=${encodeURIComponent(state)}`,
    });
    expect(back.headers.location).toContain("hr=authorized");
    // The state is used once.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/hr/oauth/callback?code=the-code&state=${encodeURIComponent(state)}`,
        })
      ).headers.location,
    ).toContain("hr=authorization_failed");
    expect((await call("GET", "/v1/admin/hr", org.token)).json().connection.needsAuthorization).toBe(false);

    // Each use replaces the refresh token; runs keep working because the successor is saved.
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(preview).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    const run = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json()
      .run as HrRunView;
    expect(run.status, run.error ?? "").toBe("succeeded");
    const ian = (await person(`ian@${domain}`))!;
    expect(ian).toMatchObject({
      department: "Engineering",
      jobTitle: "CTO",
      location: "Munich",
      entryDate: "2019-05-01",
    });
    expect((await person(`jo@${domain}`))!.managerId).toBe(ian.id);
    expect(await person(`kai@${domain}`)).toBeUndefined();
    // Saved credentials hold neither the client secret nor a token in the view.
    expect(JSON.stringify((await call("GET", "/v1/admin/hr", org.token)).json())).not.toMatch(
      /ohrm-secret|r-[0-9a-f]{8}/,
    );
  });
});
