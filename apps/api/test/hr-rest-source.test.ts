import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { HrRunView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { at, paths } from "../src/hr/rest.js";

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
  const domain = `rest-${randomBytes(4).toString("hex")}.test`;
  const record = (await call("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await call("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  return { org, domain };
}
const person = async (email: string) =>
  (
    await ctx.services.sql<{ id: string; name: string; department: string | null; managerId: string | null }[]>`
    select id, name, department, manager_id from users where email = ${email}`
  )[0];
const people = (domain: string) => [
  {
    id: 1,
    name: { first: "Ana", last: "Ames" },
    contact: { email: `ana@${domain}` },
    org: { department: "Legal" },
    manager: null,
    state: "active",
  },
  {
    id: 2,
    name: { first: "Ben", last: "Bauer" },
    contact: { email: `ben@${domain}` },
    org: { department: "Legal" },
    manager: { id: 1 },
    state: "active",
  },
  {
    id: 3,
    name: { first: "Cem", last: "Cole" },
    contact: { email: `cem@${domain}` },
    org: { department: "Legal" },
    manager: null,
    state: "left",
  },
];
const mappings = {
  email: { by: "id", key: "contact.email" },
  firstName: { by: "id", key: "name.first" },
  lastName: { by: "id", key: "$.name.last" },
  department: { by: "id", key: "org.department" },
  managerId: { by: "id", key: "manager.id" },
  status: { by: "id", key: "state" },
};

describe("a configurable REST source (ADR 0062)", () => {
  it("follows JSON paths", () => {
    const item = { a: { b: [{ c: "x" }] }, n: 3 };
    expect(at(item, "a.b.0.c")).toBe("x");
    expect(at(item, "$.n")).toBe(3);
    expect(at(item, "a.missing.c")).toBeUndefined();
    expect(paths(item)).toEqual(["a.b.0.c", "n"]);
  });

  it("pages by number with a bearer token, maps fields by path, lists paths without values", async () => {
    const { org, domain } = await organisation();
    let key = "data";
    const base = await fake((req, url) => {
      if (req.headers.authorization !== "Bearer tok-1") return { status: 401, json: { message: "no" } };
      const page = Number(url.searchParams.get("p"));
      const size = Number(url.searchParams.get("per"));
      return { json: { [key]: people(domain).slice((page - 1) * size, page * size) } };
    });
    const rest = {
      url: `${base}/api/people?active=all`,
      auth: "bearer",
      itemsPath: "data",
      idPath: "id",
      pagination: { mode: "page", param: "p", sizeParam: "per", size: 2, start: 1 },
    };
    expect(
      (await call("PUT", "/v1/admin/hr", org.token, { kind: "rest", rest, clientSecret: "wrong" })).json().error,
    ).toBe("integration_key_invalid");
    const saved = await call("PUT", "/v1/admin/hr", org.token, {
      kind: "rest",
      rest,
      clientSecret: "tok-1",
      fieldMappings: mappings,
      teamsFrom: "department",
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const fields = await call("GET", "/v1/admin/hr/fields", org.token);
    expect((fields.json().fields as { id: string }[]).map((f) => f.id)).toEqual(
      expect.arrayContaining(["contact.email", "org.department"]),
    );
    expect(fields.body).not.toContain(domain);
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(preview).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    const run = (await call("POST", "/v1/admin/hr/run", org.token, { previewRunId: preview.id })).json()
      .run as HrRunView;
    expect(run.status, run.error ?? "").toBe("succeeded");
    const ana = (await person(`ana@${domain}`))!;
    expect(ana).toMatchObject({ name: "Ana Ames", department: "Legal" });
    expect((await person(`ben@${domain}`))!.managerId).toBe(ana.id);
    expect(await person(`cem@${domain}`)).toBeUndefined();

    // A wrong path to the list is refused when saving; an API that changes its answers later fails the run.
    expect(
      (
        await call("PUT", "/v1/admin/hr", org.token, {
          kind: "rest",
          rest: { ...rest, itemsPath: "items" },
          fieldMappings: mappings,
        })
      ).json().error,
    ).toBe("hr_rest_invalid");
    key = "rows";
    expect((await call("POST", "/v1/admin/hr/run", org.token)).json().run).toMatchObject({
      status: "failed",
      errorCode: "hr_rest_invalid",
    });
    expect((await person(`ana@${domain}`))!.department).toBe("Legal");
  });

  it("signs in with OAuth client credentials and follows next addresses only on the same server", async () => {
    const { org, domain } = await organisation();
    let foreignNext = false;
    let tokens = 0;
    const base = await fake((req, url, body) => {
      if (url.pathname === "/oauth/token") {
        const form = new URLSearchParams(body);
        if (
          form.get("grant_type") !== "client_credentials" ||
          form.get("client_id") !== "app" ||
          form.get("client_secret") !== "s3" ||
          form.get("scope") !== "people.read"
        )
          return { status: 401, json: { error: "invalid_client" } };
        tokens++;
        return { json: { access_token: "oat", token_type: "Bearer" } };
      }
      if (req.headers.authorization !== "Bearer oat") return { status: 401, json: { message: "no" } };
      const all = people(domain);
      if (url.searchParams.get("after") === "2") return { json: { results: all.slice(2), links: { next: null } } };
      return {
        json: {
          results: all.slice(0, 2),
          links: { next: foreignNext ? "http://localhost:1/steal?after=2" : "/api/v2/staff?after=2" },
        },
      };
    });
    const rest = {
      url: `${base}/api/v2/staff`,
      auth: "oauth2",
      tokenUrl: `${base}/oauth/token`,
      scope: "people.read",
      itemsPath: "results",
      pagination: { mode: "next_url", nextPath: "links.next" },
    };
    const saved = await call("PUT", "/v1/admin/hr", org.token, {
      kind: "rest",
      rest,
      clientId: "app",
      clientSecret: "s3",
      fieldMappings: mappings,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(preview).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    expect(tokens).toBeGreaterThan(0);
    foreignNext = true;
    expect((await call("POST", "/v1/admin/hr/preview", org.token)).json().run.status).toBe("failed");
  });

  it("sends an API key in a named header and pages by cursor", async () => {
    const { org, domain } = await organisation();
    const base = await fake((req, url) => {
      if (req.headers["x-api-key"] !== "k-9") return { status: 403, json: { message: "forbidden" } };
      const all = people(domain);
      return url.searchParams.get("cursor") === "c2"
        ? { json: { items: all.slice(1), meta: { next: null } } }
        : { json: { items: all.slice(0, 1), meta: { next: "c2" } } };
    });
    const rest = {
      url: `${base}/people`,
      auth: "header",
      headerName: "X-API-Key",
      itemsPath: "items",
      pagination: { mode: "cursor", param: "cursor", nextPath: "meta.next" },
    };
    const saved = await call("PUT", "/v1/admin/hr", org.token, {
      kind: "rest",
      rest,
      clientSecret: "k-9",
      fieldMappings: mappings,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const preview = (await call("POST", "/v1/admin/hr/preview", org.token)).json().run as HrRunView;
    expect(preview).toMatchObject({ status: "succeeded", counts: { people: 3, create: 2 } });
    // Other sign-in method, same server: the stored key is not reused.
    expect(
      (
        await call("PUT", "/v1/admin/hr", org.token, {
          kind: "rest",
          rest: { ...rest, auth: "bearer" },
          fieldMappings: mappings,
        })
      ).json().error,
    ).toBe("validation_failed");
  });
});
