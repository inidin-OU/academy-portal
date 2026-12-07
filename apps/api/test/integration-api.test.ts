import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { webhookEventTypes, type AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signedInGet, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { reencryptTenant } from "../src/crypto/reencrypt.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());
const call = (token: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const client = async (owner: AuthResponse, scopes: string[]) => {
  const result = await call(owner.token, "POST", "/v1/integrations/machine-clients", { name: "Automation", scopes });
  expect(result.statusCode, result.body).toBe(201);
  return result.json() as { client: { id: string }; secret: string };
};
const issue = (c: { client: { id: string }; secret: string }, scope?: string) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/integration-oauth/token",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: "Basic " + Buffer.from(c.client.id + ":" + c.secret).toString("base64"),
    },
    payload: new URLSearchParams({ grant_type: "client_credentials", ...(scope ? { scope } : {}) }).toString(),
  });

describe("independent integration identities", () => {
  it("issues short-lived scoped tokens and revokes all of them immediately", async () => {
    const owner = await signup(ctx.app),
      c = await client(owner, ["people:read"]);
    expect((await issue(c, "webhooks:write")).json().error).toBe("invalid_scope");
    const response = await issue(c);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const { access_token, expires_in } = response.json();
    expect(expires_in).toBe(900);
    const people = await call(access_token, "GET", "/v1/integration-api/people");
    expect(people.json().items.map((p: { id: string }) => p.id)).toContain(owner.user.id);
    expect((await call(access_token, "GET", "/v1/integration-api/certificates")).statusCode).toBe(403);
    expect((await call(access_token, "GET", "/v1/integrations/machine-clients")).statusCode).toBe(403);
    expect((await call(access_token, "GET", "/v1/me")).statusCode).toBe(401);
    const [stored] = await ctx.services.sql`select secret_hash from machine_clients where id=${c.client.id}`;
    expect(stored!.secretHash).not.toBe(c.secret);
    const listing = await call(owner.token, "GET", "/v1/integrations/machine-clients");
    expect(listing.body).not.toContain(c.secret);
    expect(listing.body).not.toContain(stored!.secretHash);
    await call(owner.token, "DELETE", "/v1/integrations/machine-clients/" + c.client.id);
    expect((await call(access_token, "GET", "/v1/integration-api/people")).statusCode).toBe(401);
    expect((await issue(c)).json().error).toBe("invalid_client");
  });
  it("isolates tenants, pages deterministically, checks expiry and current scopes", async () => {
    const owner = await signup(ctx.app),
      other = await signup(ctx.app),
      c = await client(owner, ["people:read", "courses:read"]);
    await addUser(ctx.app, owner, "student");
    const token = (await issue(c, "people:read")).json().access_token;
    const first = (await call(token, "GET", "/v1/integration-api/people?limit=1")).json();
    expect(first.items).toHaveLength(1);
    expect(first.next).toBe(first.items[0].id);
    const second = (await call(token, "GET", "/v1/integration-api/people?limit=1&after=" + first.next)).json();
    expect(second.items).toHaveLength(1);
    expect(second.items[0].id).not.toBe(first.items[0].id);
    expect(second.next).toBeNull();
    expect([...first.items, ...second.items].some((p: { id: string }) => p.id === other.user.id)).toBe(false);
    expect((await call(token, "GET", "/v1/integration-api/courses")).statusCode).toBe(403);
    expect(
      await withTenant(
        ctx.services.sql,
        { tenantId: other.user.tenantId },
        (tx) => tx`select id from machine_clients where id=${c.client.id}`,
      ),
    ).toEqual([]);
    await ctx.services.sql`update machine_clients set scopes=array['courses:read'] where id=${c.client.id}`;
    expect((await call(token, "GET", "/v1/integration-api/people")).statusCode).toBe(403);
    await ctx.services.sql`update machine_clients set scopes=array['people:read'] where id=${c.client.id}`;
    await ctx.services
      .sql`update machine_tokens set expires_at=now()-interval '1 minute' where client_id=${c.client.id}`;
    expect((await call(token, "GET", "/v1/integration-api/people")).statusCode).toBe(401);
  });
  it("rejects mixed OAuth authentication and duplicate form fields", async () => {
    const owner = await signup(ctx.app),
      c = await client(owner, ["people:read"]);
    const headers = {
      "content-type": "application/x-www-form-urlencoded",
      authorization: "Basic " + Buffer.from(c.client.id + ":" + c.secret).toString("base64"),
    };
    const mixed = await ctx.app.inject({
      method: "POST",
      url: "/v1/integration-oauth/token",
      headers,
      payload: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: c.client.id,
        client_secret: c.secret,
      }).toString(),
    });
    expect(mixed.statusCode).toBe(400);
    const duplicate = await ctx.app.inject({
      method: "POST",
      url: "/v1/integration-oauth/token",
      headers,
      payload: "grant_type=client_credentials&scope=people%3Aread&scope=webhooks%3Awrite",
    });
    expect(duplicate.statusCode).toBe(400);
    expect((await issue({ ...c, secret: "incorrect" })).statusCode).toBe(401);
  });
  it("keeps machine access independent of the creating person while rejecting their stale session", async () => {
    const owner = await signup(ctx.app),
      admin = await addUser(ctx.app, owner, "org_admin"),
      c = await client(admin, ["people:read"]);
    const token = (await issue(c)).json().access_token;
    await ctx.services.sql`update users set roles=array['student'] where id=${admin.user.id}`;
    expect((await call(admin.token, "GET", "/v1/integrations/machine-clients")).statusCode).toBe(403);
    expect((await call(admin.token, "GET", "/v1/admin/webhooks")).statusCode).toBe(403);
    expect((await call(token, "GET", "/v1/integration-api/people")).statusCode).toBe(200);
  });
  it("lets a read-only personal token read the integration routes and change nothing", async () => {
    const owner = await signup(ctx.app);
    const make = async (readOnly: boolean) => {
      const r = await call(owner.token, "POST", "/v1/me/tokens", { name: readOnly ? "Reads" : "Writes", readOnly });
      expect(r.statusCode, r.body).toBe(201);
      return r.json().secret as string;
    };
    const reads = await make(true),
      writes = await make(false);
    const person = (token: string, email: string) =>
      ctx.app.inject({
        method: "PUT",
        url: "/v1/integration-api/people",
        headers: bearer(token),
        payload: { email, name: "Ada Lovelace" },
      });
    const refused = await person(reads, "read-only@example.com");
    expect(refused.statusCode, refused.body).toBe(403);
    expect(refused.json().error).toBe("read_only");
    expect(
      (
        await call(reads, "POST", "/v1/admin/webhooks", {
          url: "https://receiver.example/ro",
          events: ["person.created"],
        })
      ).json().error,
    ).toBe("read_only");
    const [none] = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx`select count(*)::int as n from users where email='read-only@example.com'`,
    );
    expect(none!.n).toBe(0);
    const listed = await call(reads, "GET", "/v1/integration-api/people");
    expect(listed.statusCode, listed.body).toBe(200);
    expect(listed.json().items.map((p: { id: string }) => p.id)).toContain(owner.user.id);
    const made = await person(writes, "writes@example.com");
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json().created).toBe(true);
  });
  it("reuses existing webhooks for scoped machines, personal tokens and MCP", async () => {
    const owner = await signup(ctx.app),
      other = await signup(ctx.app),
      c = await client(owner, ["webhooks:read", "webhooks:write"]);
    const token = (await issue(c)).json().access_token;
    const created = await call(token, "POST", "/v1/admin/webhooks", {
      url: "https://receiver.example/events",
      events: ["person.updated"],
    });
    expect(created.statusCode, created.body).toBe(201);
    const { webhook, secret } = created.json();
    expect((await call(other.token, "GET", "/v1/admin/webhooks/" + webhook.id + "/deliveries")).statusCode).toBe(404);
    const readToken = (await issue(c, "webhooks:read")).json().access_token;
    expect((await call(readToken, "GET", "/v1/admin/webhooks")).json().webhooks[0].id).toBe(webhook.id);
    expect((await call(readToken, "DELETE", "/v1/admin/webhooks/" + webhook.id)).statusCode).toBe(403);
    expect((await call(token, "GET", "/v1/integrations/events")).json().events).toEqual(webhookEventTypes);
    const personal = (await call(owner.token, "POST", "/v1/me/tokens", { name: "Integration MCP" })).json().secret;
    expect((await call(personal, "GET", "/v1/admin/webhooks")).statusCode).toBe(200);
    // A machine client's secret never goes to a token.
    expect(
      (
        await call(personal, "POST", "/v1/integrations/machine-clients", {
          name: "From a script",
          scopes: ["people:read"],
        })
      ).json().error,
    ).toBe("own_session_required");
    const rpc = await ctx.app.inject({
      method: "POST",
      url: "/v1/mcp",
      headers: { ...bearer(personal), accept: "application/json, text/event-stream" },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_webhooks", arguments: {} } },
    });
    expect(rpc.statusCode, rpc.body).toBe(200);
    expect(rpc.json().result.isError).not.toBe(true);
    expect(rpc.body).toContain(webhook.id);
    expect(rpc.body).not.toContain(secret);
    await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, async (tx) => {
      await ctx.services.keyring.createKey(tx, owner.user.tenantId, { provider: "platform" });
      expect(
        (await reencryptTenant(tx, ctx.services.keyring, owner.user.tenantId))["webhook_subscriptions.secret"],
      ).toBe(1);
      const [row] = await tx`select secret from webhook_subscriptions where id=${webhook.id}`;
      expect(
        await ctx.services.keyring.decrypt(tx, owner.user.tenantId, "webhook_subscriptions.secret", row!.secret),
      ).toBe(secret);
    });
    await call(token, "DELETE", "/v1/admin/webhooks/" + webhook.id);
  });
  it("publishes valid OpenAPI 3.1 with typed integration contracts and portal route coverage", async () => {
    const response = await signedInGet(ctx, "/v1/openapi.json");
    expect(response.statusCode, response.body).toBe(200);
    const doc = response.json(),
      schema = JSON.parse(readFileSync(new URL("./fixtures/openapi-3.1-schema.json", import.meta.url), "utf8"));
    // AJV supports dynamic anchors only at schema roots. The official OAS document
    // schema has #meta in $defs; no dialect override is used here, so bind that
    // dynamic reference to its exact default target before compiling.
    // https://ajv.js.org/guide/combining-schemas.html#extending-recursive-schemas
    const bindDefaultDialect = (node: Record<string, unknown>): void => {
      if (node.$dynamicRef === "#meta") {
        delete node.$dynamicRef;
        node.$ref = "#/$defs/schema";
      }
      if (node.$dynamicAnchor === "meta") delete node.$dynamicAnchor;
      for (const child of Object.values(node))
        if (child && typeof child === "object") bindDefaultDialect(child as Record<string, unknown>);
    };
    expect(schema.$defs.schema.$dynamicAnchor).toBe("meta");
    bindDefaultDialect(schema);
    const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true }),
      validate = ajv.compile(schema);
    expect(validate(doc), JSON.stringify(validate.errors?.slice(0, 8))).toBe(true);
    for (const component of Object.values(doc.components.schemas))
      expect(ajv.validateSchema(component as object), JSON.stringify(ajv.errors?.slice(0, 8))).toBe(true);
    expect(validate({ ...doc, openapi: "9.0.0" })).toBe(false);
    expect(
      validate({
        ...doc,
        paths: {
          "/bad/{id}": {
            get: {
              parameters: [{ name: "id", in: "path", required: false, schema: { type: "string" } }],
              responses: { "200": { description: "OK" } },
            },
          },
        },
      }),
    ).toBe(false);
    const checkRefs = (value: unknown): void => {
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        if (key === "$ref" && typeof child === "string" && child.startsWith("#/")) {
          const target = child
            .slice(2)
            .split("/")
            .reduce((node, part) => node?.[part.replaceAll("~1", "/").replaceAll("~0", "~")], doc);
          expect(target, child).toBeDefined();
        } else checkRefs(child);
      }
    };
    checkRefs(doc);
    expect(Object.keys(doc.paths).length).toBeGreaterThan(200);
    for (const path of [
      "/v1/integration-oauth/token",
      "/v1/admin/webhooks",
      "/v1/integration-api/people",
      "/v1/courses/{id}",
      "/v1/live-sessions/{id}/attendance",
      "/v1/mcp",
    ])
      expect(doc.paths[path], path).toBeDefined();
    expect(
      doc.paths["/v1/admin/webhooks"].post.requestBody.content["application/json"].schema.properties,
    ).toHaveProperty("events");
    expect(
      doc.paths["/v1/admin/webhooks"].post.responses["201"].content["application/json"].schema.properties,
    ).toHaveProperty("webhook");
    expect(doc.components.schemas.WebhookEventV1.properties.type.enum).toContain("person.updated");
    expect((await signedInGet(ctx, "/v1/api-docs")).headers["content-type"]).toContain("text/html");
  });
});
