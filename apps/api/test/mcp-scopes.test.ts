import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseOAuthScopes, type AuthResponse } from "@academy/contracts";
import { TOOLS } from "../src/modules/mcp/tools.js";
import { scopeOfRequest, scopeOfTool } from "../src/modules/mcp/scopes.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { clientAddress } from "./client-address.js";

// Its own address for registering agents: the limit per address is not shared with other files.
const ADDRESS = clientAddress(import.meta.url);

/** OAuth scopes for agents and the learning app (ADR 0341). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const form = (body: Record<string, string>) => ({
  method: "POST" as const,
  url: "/v1/oauth/token",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  payload: new URLSearchParams(body).toString(),
});
const mcp = (token: string, method: string, params: object = {}) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/mcp",
    headers: bearer(token),
    payload: { jsonrpc: "2.0", id: 1, method, params },
  });

async function register() {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/register",
    remoteAddress: ADDRESS,
    payload: { client_name: "Learning app test", redirect_uris: [REDIRECT] },
  });
  expect(res.statusCode).toBe(201);
  return res.json().client_id as string;
}

/** Consent as the web page sends it, then the code for tokens. */
async function connect(user: AuthResponse, clientId: string, scope?: string) {
  const verifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(verifier).digest("base64url");
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/authorize",
    headers: bearer(user.token),
    payload: { clientId, redirectUri: REDIRECT, codeChallenge, allow: true, ...(scope !== undefined ? { scope } : {}) },
  });
  expect(res.statusCode).toBe(200);
  const code = new URL(res.json().redirect).searchParams.get("code")!;
  const tokens = await ctx.app.inject(
    form({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    }),
  );
  expect(tokens.statusCode).toBe(200);
  return tokens.json() as { access_token: string; refresh_token: string; scope: string };
}

const toolNames = async (token: string) =>
  ((await mcp(token, "tools/list")).json().result.tools as { name: string }[]).map((t) => t.name);

describe("which scope a tool needs", () => {
  it("splits what every learner may do into reading, learning, messages and purchases; the rest needs mcp", () => {
    const of = (name: string) => scopeOfTool(TOOLS.get(name)!);
    expect(of("my_courses")).toBe("learn:read");
    expect(of("get_course")).toBe("learn:read");
    expect(of("my_calendar")).toBe("learn:read");
    expect(of("list_creative_rooms")).toBe("learn:read");
    expect(of("add_note")).toBe("learn:write");
    expect(of("update_lesson_progress")).toBe("learn:write");
    expect(of("register_for_live_session")).toBe("learn:write");
    expect(of("list_messages")).toBe("messages");
    expect(of("reply_in_conversation")).toBe("messages");
    expect(of("reply_to_platform_team")).toBe("messages");
    expect(of("buy_course")).toBe("purchase");
    expect(of("premium_checkout")).toBe("purchase");
    expect(of("my_purchases")).toBe("purchase");
    expect(of("platform_pricing")).toBe("purchase");
    // Teaching, managing a team, administration: only with everything.
    expect(of("create_course")).toBe("mcp");
    expect(of("my_team")).toBe("mcp");
    expect(of("run_report")).toBe("mcp");
    expect(of("company_sign_in")).toBe("mcp");
  });

  it("gives reading scopes only to reading tools, and every purchase rule matches a tool", () => {
    for (const tool of TOOLS.values()) {
      if (tool.local) continue;
      if (scopeOfTool(tool) === "learn:read") expect(tool.method, tool.name).toBe("GET");
      if (scopeOfTool(tool) === "learn:write") expect(tool.method, tool.name).not.toBe("GET");
    }
    const purchase = [...TOOLS.values()].filter((t) => scopeOfTool(t) === "purchase").map((t) => t.name);
    expect(purchase.length).toBeGreaterThanOrEqual(25);
  });

  it("asks mcp for a route without a tool, and finds routes by their parameters' names", () => {
    expect(scopeOfRequest("GET", "/v1/no-such-route")).toBe("mcp");
    expect(scopeOfRequest("GET", "/v1/courses/:id")).toBe("learn:read");
    expect(scopeOfRequest("HEAD", "/v1/courses/:courseId")).toBe("learn:read");
  });

  it("reads scope strings as OAuth sends them", () => {
    expect(parseOAuthScopes("learn:write  learn:read openid")).toEqual(["learn:read", "learn:write"]);
    expect(parseOAuthScopes("purchase mcp")).toEqual(["mcp"]);
    expect(parseOAuthScopes(undefined)).toEqual([]);
  });
});

describe("agents allowed only some scopes", () => {
  it("publishes the scopes and keeps agents without ours at everything", async () => {
    const meta = (await ctx.app.inject({ method: "GET", url: "/.well-known/oauth-authorization-server" })).json();
    expect(meta.scopes_supported).toEqual(["mcp", "learn:read", "learn:write", "messages", "purchase", "voice"]);

    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const clientId = await register();
    // Asked nothing we know: everything, as before scopes.
    const all = await connect(student, clientId, "openid profile");
    expect(all.scope).toBe("mcp");
    expect(await toolNames(all.access_token)).toEqual(
      expect.arrayContaining(["add_note", "list_messages", "buy_course"]),
    );
  });

  it("keeps an agent with learn:write off what only the person's own app may do (APP_FIRST)", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const agent = await connect(student, await register(), "learn:read learn:write");
    const res = (
      await mcp(agent.access_token, "tools/call", {
        name: "call_tool",
        arguments: {
          name: "create_external_training",
          arguments: { title: "First aid", provider: "Red Cross", completedOn: "2026-10-01", passed: true },
        },
      })
    ).json();
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toMatch(/mcp|not allowed|insufficient/i);
  });

  it("lists, runs and reaches only the tools of the allowed scopes", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const clientId = await register();

    const view = (
      await ctx.app.inject({
        method: "GET",
        url: `/v1/oauth/clients/${clientId}?scope=${encodeURIComponent("learn:read")}`,
        headers: bearer(student.token),
      })
    ).json();
    expect(view.client.scopes).toEqual(["learn:read"]);

    const reading = await connect(student, clientId, "learn:read");
    expect(reading.scope).toBe("learn:read");
    const names = await toolNames(reading.access_token);
    expect(names).toContain("my_course_progress");
    expect(names).not.toContain("add_note");
    expect(names).not.toContain("list_messages");
    expect(names).not.toContain("buy_course");

    // call_tool doesn't get around it.
    const blocked = (
      await mcp(reading.access_token, "tools/call", {
        name: "call_tool",
        arguments: { name: "add_note", arguments: { body: "x" } },
      })
    ).json();
    expect(blocked.result.isError).toBe(true);
    expect(blocked.result.content[0].text).toContain("learn:write");
    const read = (await mcp(reading.access_token, "tools/call", { name: "my_courses", arguments: {} })).json();
    expect(read.result.isError).toBeUndefined();

    // Nor does the API behind it: a session carrying scopes reaches only their routes.
    const claims = ctx.app.jwt.decode<Record<string, unknown>>(student.token)!;
    delete claims.iat;
    delete claims.exp;
    const scoped = ctx.app.jwt.sign({ ...claims, via: "access_token", scp: ["learn:read"] } as never, {
      expiresIn: "5m",
    });
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me/courses", headers: bearer(scoped) })).statusCode).toBe(
      200,
    );
    const write = await ctx.app.inject({ method: "POST", url: "/v1/notes", headers: bearer(scoped), payload: {} });
    expect(write.statusCode).toBe(403);
    expect(write.json().error).toBe("insufficient_scope");
    expect((await ctx.app.inject({ method: "GET", url: "/v1/inbox", headers: bearer(scoped) })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me/agents", headers: bearer(scoped) })).statusCode).toBe(
      403,
    );

    // The person sees what they allowed.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/agents", headers: bearer(student.token) })).json().agents,
    ).toEqual([expect.objectContaining({ clientId, scopes: ["learn:read"] })]);

    // A refresh keeps or narrows the scopes, never widens them.
    const wider = await ctx.app.inject(
      form({
        grant_type: "refresh_token",
        refresh_token: reading.refresh_token,
        client_id: clientId,
        scope: "learn:read learn:write",
      }),
    );
    expect(wider.statusCode).toBe(400);
    expect(wider.json().error).toBe("invalid_scope");
    const same = await ctx.app.inject(
      form({ grant_type: "refresh_token", refresh_token: reading.refresh_token, client_id: clientId }),
    );
    expect(same.json().scope).toBe("learn:read");
    expect(await toolNames(same.json().access_token)).not.toContain("add_note");
  });

  it("lets a learner's app learn, message and buy, but not teach or administer", async () => {
    const owner = await signup(ctx.app);
    const clientId = await register();
    const app = await connect(owner, clientId, "learn:read learn:write messages purchase");
    expect(app.scope).toBe("learn:read learn:write messages purchase");
    const names = await toolNames(app.access_token);
    expect(names).toEqual(expect.arrayContaining(["my_courses", "add_note", "list_messages", "buy_course"]));
    // The owner may administer, but this connection wasn't allowed to.
    expect(names).not.toContain("create_course");
    expect(names).not.toContain("company_sign_in");
    const found = (
      await mcp(app.access_token, "tools/call", { name: "search_tools", arguments: { query: "sign in connections" } })
    ).json();
    expect(JSON.stringify(found.result.structuredContent)).not.toContain("company_sign_in");
    // Integrations refuse it outright.
    const integration = await ctx.app.inject({
      method: "GET",
      url: "/v1/integration-api/course-runs",
      headers: bearer(app.access_token),
    });
    expect(integration.statusCode).toBe(403);
    expect(integration.json().error).toBe("insufficient_scope");
  });
});
