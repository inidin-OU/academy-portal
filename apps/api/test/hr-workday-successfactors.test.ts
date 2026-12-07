import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { DOMParser } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import type { HrRunView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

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
  const domain = `ws-${randomBytes(4).toString("hex")}.test`;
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
      }[]
    >`
    select id, name, department, location, job_title, entry_date::text, manager_id from users where email = ${email}`
  )[0];
async function connectAndRun(token: string, settings: object) {
  const saved = await call("PUT", "/v1/admin/hr", token, settings);
  expect(saved.statusCode, saved.body).toBe(200);
  const preview = (await call("POST", "/v1/admin/hr/preview", token)).json().run as HrRunView;
  expect(preview.status, preview.error ?? "").toBe("succeeded");
  const run = (await call("POST", "/v1/admin/hr/run", token, { previewRunId: preview.id })).json().run as HrRunView;
  expect(run.status, run.error ?? "").toBe("succeeded");
  return { preview, run };
}

describe("Workday and SAP SuccessFactors (ADR 0070)", () => {
  it("Workday: a custom report as a web service, read as JSON with the Integration System User", async () => {
    const { org, domain } = await organisation();
    const entries = [
      {
        Employee_ID: "21001",
        Email: `ana@${domain}`,
        First_Name: "Ana",
        Last_Name: "Alt",
        Business_Title: "Lead",
        Department: [{ Descriptor: "Finance" }],
        Location: "Berlin",
        Hire_Date: "2019-01-14-08:00",
        Active: "1",
      },
      {
        Employee_ID: "21002",
        Email: `bea@${domain}`,
        First_Name: "Bea",
        Last_Name: "Berg",
        Business_Title: "Analyst",
        Department: [{ Descriptor: "Finance" }],
        Location: "Berlin",
        Hire_Date: "2021-03-01-08:00",
        Active: "1",
        Manager_ID: "21001",
      },
      {
        Employee_ID: "21003",
        Email: `cid@${domain}`,
        First_Name: "Cid",
        Last_Name: "Cole",
        Business_Title: "Clerk",
        Location: "Köln",
        Hire_Date: "2015-01-01-08:00",
        Termination_Date: "2025-05-31-07:00",
        Active: "0",
      },
    ];
    let asked = "";
    const base = await fake((req, url) => {
      if (req.headers.authorization !== `Basic ${Buffer.from("ISU_Academy@acme:pw").toString("base64")}`)
        return { status: 401, json: { error: "invalid username or password" } };
      asked = url.pathname + url.search;
      return { json: { Report_Entry: entries } };
    });
    const reportUrl = `${base}/ccx/service/customreport2/acme/ISU_Academy/Academy_People`;
    const settings = { kind: "workday", baseUrl: reportUrl, clientId: "ISU_Academy@acme" };
    expect((await call("PUT", "/v1/admin/hr", org.token, { ...settings, clientSecret: "wrong" })).json().error).toBe(
      "integration_key_invalid",
    );
    const { preview } = await connectAndRun(org.token, { ...settings, clientSecret: "pw" });
    expect(asked).toBe("/ccx/service/customreport2/acme/ISU_Academy/Academy_People?format=json");
    expect(preview.counts).toMatchObject({ people: 3, create: 2 });
    const ana = (await person(`ana@${domain}`))!;
    expect(ana).toMatchObject({
      name: "Ana Alt",
      jobTitle: "Lead",
      department: "Finance",
      location: "Berlin",
      entryDate: "2019-01-14",
    });
    expect((await person(`bea@${domain}`))!.managerId).toBe(ana.id);
    expect(await person(`cid@${domain}`)).toBeUndefined();
    // The report's column aliases to choose from, not its values.
    const fields = (await call("GET", "/v1/admin/hr/fields", org.token)).json().fields as { id: string }[];
    expect(fields.map((f) => f.id)).toEqual(
      expect.arrayContaining(["Business_Title", "Manager_ID", "Termination_Date"]),
    );
    expect(JSON.stringify(fields)).not.toContain("Finance");
    // A report without Employee_ID stops the run and changes no one.
    entries.forEach((e) => {
      delete (e as Partial<typeof e>).Employee_ID;
    });
    const failed = (await call("POST", "/v1/admin/hr/run", org.token)).json().run as HrRunView;
    expect(failed.status).toBe("failed");
  });

  it("SuccessFactors: a self-signed SAML bearer assertion for a token, then the User entity page by page", async () => {
    const { org, domain } = await organisation();
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
    const users = [
      {
        userId: "sf1",
        empId: "E1",
        email: `ana@${domain}`,
        firstName: "Ana",
        lastName: "Alt",
        displayName: "Ana Alt",
        status: "t",
        title: "Lead",
        department: "Finance",
        location: "Berlin",
        hireDate: "/Date(1547424000000)/",
        manager: null,
      },
      {
        userId: "sf2",
        empId: "E2",
        email: `bea@${domain}`,
        firstName: "Bea",
        lastName: "Berg",
        displayName: "Bea Berg",
        status: "t",
        title: "Analyst",
        department: "Finance",
        location: "Berlin",
        hireDate: "/Date(1614556800000)/",
        manager: { userId: "sf1" },
      },
      {
        userId: "sf3",
        empId: "E3",
        email: `cid@${domain}`,
        firstName: "Cid",
        lastName: "Cole",
        displayName: "Cid Cole",
        status: "f",
        title: "Clerk",
        department: "Lager",
        location: "Köln",
        hireDate: "/Date(1420070400000)/",
        manager: { userId: "sf1" },
      },
    ];
    let tokens = 0;
    let filter = "";
    let base = "";
    base = await fake((req, url, body) => {
      if (url.pathname === "/oauth/token") {
        const form = new URLSearchParams(body);
        if (
          form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:saml2-bearer" ||
          form.get("company_id") !== "ACME" ||
          form.get("client_id") !== "APIKEY"
        )
          return { status: 400, json: { error: "invalid_request" } };
        const xml = Buffer.from(form.get("assertion") ?? "", "base64").toString();
        const signature = new DOMParser()
          .parseFromString(xml, "text/xml")
          .getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "Signature")[0];
        const check = new SignedXml({ publicCert: publicKey });
        let valid = false;
        try {
          check.loadSignature(String(signature));
          valid = check.checkSignature(xml);
        } catch {
          valid = false;
        }
        if (!valid || !xml.includes(">sfapi</saml2:NameID>") || !xml.includes(`Recipient="${base}/oauth/token"`))
          return { status: 401, json: { error: "Unable to validate the assertion" } };
        tokens++;
        return { json: { access_token: "sf-token", token_type: "Bearer", expires_in: 86400 } };
      }
      if (req.headers.authorization !== "Bearer sf-token")
        return { status: 401, json: { error: { message: "not authorised" } } };
      filter = url.searchParams.get("$filter") ?? filter;
      if (url.searchParams.get("$top") === "1") return { json: { d: { results: users.slice(0, 1) } } };
      if (url.searchParams.get("$skiptoken") === "2") return { json: { d: { results: users.slice(2) } } };
      return { json: { d: { results: users.slice(0, 2), __next: `${base}/odata/v2/User?$skiptoken=2` } } };
    });
    const settings = {
      kind: "successfactors",
      baseUrl: base,
      database: "ACME",
      clientId: "sfapi",
      clientSecret: "APIKEY",
    };
    // Without the key there is no sign-in; with another key SuccessFactors refuses it.
    expect((await call("PUT", "/v1/admin/hr", org.token, settings)).statusCode).toBeGreaterThanOrEqual(400);
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 })
      .privateKey.export({ type: "pkcs8", format: "pem" })
      .toString();
    expect((await call("PUT", "/v1/admin/hr", org.token, { ...settings, privateKey: other })).json().error).toBe(
      "integration_key_invalid",
    );
    const { preview } = await connectAndRun(org.token, { ...settings, privateKey });
    expect(filter).toContain("status in 't','T','f','F'");
    expect(preview.counts).toMatchObject({ people: 3, create: 2 });
    const ana = (await person(`ana@${domain}`))!;
    expect(ana).toMatchObject({
      name: "Ana Alt",
      jobTitle: "Lead",
      department: "Finance",
      location: "Berlin",
      entryDate: "2019-01-14",
    });
    expect((await person(`bea@${domain}`))!.managerId).toBe(ana.id);
    expect(await person(`cid@${domain}`)).toBeUndefined();
    // One token per run, reused across pages.
    expect(tokens).toBeLessThanOrEqual(3);
    // Saving again without a new key keeps the stored one.
    expect(
      (await call("PUT", "/v1/admin/hr", org.token, { kind: "successfactors", baseUrl: base, database: "ACME" }))
        .statusCode,
    ).toBe(200);
  });
});
