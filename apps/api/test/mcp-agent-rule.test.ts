import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgentRule, AuthResponse } from "@academy/contracts";
import {
  addUser,
  authHeaders,
  bearer,
  createTestApp,
  pairLearningApp,
  platformAccountSession,
  signup,
  type TestContext,
} from "./helpers.js";
import { clientAddress } from "./client-address.js";

// Its own address for registering agents: the limit per address is not shared with other files.
const ADDRESS = clientAddress(import.meta.url);

/** The organisation's rule for AI agents (ADR 0503): allowed, read only, off. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
let rpcId = 0;
const mcp = (token: string, method: string, params: object = {}) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/mcp",
    headers: bearer(token),
    payload: { jsonrpc: "2.0", id: ++rpcId, method, params },
  });
const call = (token: string, name: string, args: object = {}) => mcp(token, "tools/call", { name, arguments: args });
const toolNames = async (token: string) =>
  ((await mcp(token, "tools/list")).json().result.tools as { name: string }[]).map((t) => t.name);

const setRule = (session: AuthResponse, rule: AgentRule) =>
  ctx.app.inject({ method: "PUT", url: "/v1/admin/agent-rule", headers: bearer(session.token), payload: { rule } });

/** A personal token; an account with a password confirms with it (ADR 0371), the others signed in just now. */
async function personalToken(session: AuthResponse, password?: string) {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/me/tokens",
    headers: bearer(session.token),
    payload: { name: "Claude", ...(password ? { password } : {}) },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().secret as string;
}

/** An agent registered and connected through the consent page as the web app sends it. */
async function consent(session: AuthResponse) {
  const reg = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/register",
    remoteAddress: ADDRESS,
    payload: { client_name: "Agent test", redirect_uris: [REDIRECT] },
  });
  expect(reg.statusCode).toBe(201);
  const clientId = reg.json().client_id as string;
  const verifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(verifier).digest("base64url");
  const allow = () =>
    ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/authorize",
      headers: bearer(session.token),
      payload: { clientId, redirectUri: REDIRECT, codeChallenge, allow: true },
    });
  return { clientId, verifier, allow };
}

async function oauthAgent(session: AuthResponse) {
  const { clientId, verifier, allow } = await consent(session);
  const res = await allow();
  expect(res.statusCode, res.body).toBe(200);
  const code = new URL(res.json().redirect).searchParams.get("code")!;
  const tokens = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    }).toString(),
  });
  expect(tokens.statusCode).toBe(200);
  return tokens.json().access_token as string;
}

describe("the organisation's rule for AI agents (ADR 0503)", () => {
  it("is allowed by default: agents keep every tool their person may use", async () => {
    const owner = await signup(ctx.app);
    const rule = await ctx.app.inject({ method: "GET", url: "/v1/admin/agent-rule", headers: bearer(owner.token) });
    expect(rule.json()).toEqual({ rule: "allowed", changed: null });
    const trainer = await addUser(ctx.app, owner, "trainer");
    const mine = await ctx.app.inject({ method: "GET", url: "/v1/me/agent-rule", headers: bearer(trainer.token) });
    expect(mine.json()).toEqual({ organisationRule: { rule: "allowed", organisation: `Org ${owner.slug}` } });
    const names = await toolNames(await personalToken(trainer));
    expect(names).toContain("add_note");
    expect(names).toContain("create_course");
  });

  it("read only: personal tokens and OAuth agents get only reading tools, and every change is refused", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const token = await personalToken(trainer);
    const agent = await oauthAgent(trainer);
    expect((await setRule(owner, "read_only")).json()).toMatchObject({ rule: "read_only" });

    for (const secret of [token, agent]) {
      const names = await toolNames(secret);
      expect(names).toContain("my_courses");
      expect(names).toContain("my_agent_rule");
      expect(names).not.toContain("add_note");
      expect(names).not.toContain("create_course");
      // Reading still works, through the minted session.
      const read = await call(secret, "my_agent_rule");
      expect(read.json().result.isError).toBeUndefined();
      expect(read.json().result.structuredContent.organisationRule.rule).toBe("read_only");
      // Writing: refused directly, through call_tool, and not found by search_tools.
      const direct = await call(secret, "create_course", { title: "Agent course" });
      expect(direct.json().result.isError).toBe(true);
      expect(direct.json().result.content[0].text).toMatch(/may only read/);
      const viaCall = await call(secret, "call_tool", { name: "create_course", arguments: { title: "Agent course" } });
      expect(viaCall.json().result.isError).toBe(true);
      const found = await call(secret, "search_tools", { query: "create course" });
      const foundNames = (found.json().result.structuredContent.tools as { name: string }[]).map((t) => t.name);
      expect(foundNames).not.toContain("create_course");
    }
    // An agent connected while read only is only allowed to read too.
    const later = await oauthAgent(trainer);
    expect(await toolNames(later)).not.toContain("add_note");
  });

  it("off: the MCP endpoint refuses personal tokens and OAuth agents, naming the organisation, and back on restores them", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const token = await personalToken(student);
    const agent = await oauthAgent(student);
    expect((await setRule(owner, "off")).json()).toMatchObject({ rule: "off" });

    for (const secret of [token, agent]) {
      const res = await mcp(secret, "tools/list");
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe("agents_off");
      expect(res.json().message).toContain(`Org ${owner.slug}`);
    }
    // The consent page can't allow a new agent; denying still goes back to the agent.
    const { allow } = await consent(student);
    const refused = await allow();
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("agents_off");
    const mine = await ctx.app.inject({ method: "GET", url: "/v1/me/agent-rule", headers: bearer(student.token) });
    expect(mine.json().organisationRule.rule).toBe("off");
    // No new token for an agent either (owner 01.12.2026); a Git token is no agent and is still made.
    const make = (scope: "api" | "git") =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/me/tokens",
        headers: bearer(student.token),
        payload: { name: `New ${scope}`, scope },
      });
    const noToken = await make("api");
    expect(noToken.statusCode).toBe(403);
    expect(noToken.json().error).toBe("agents_off");
    expect(noToken.json().message).toContain(`Org ${owner.slug}`);
    expect((await make("git")).statusCode).toBe(201);
    // The person keeps what they have: nothing was revoked.
    const tokens = await ctx.app.inject({ method: "GET", url: "/v1/me/tokens", headers: bearer(student.token) });
    const scopes = (tokens.json().tokens as { scope: string }[]).map((t) => t.scope).sort();
    expect(scopes).toEqual(["api", "git"]);

    expect((await setRule(owner, "allowed")).statusCode).toBe(200);
    for (const secret of [token, agent]) {
      const back = await mcp(secret, "tools/list");
      expect(back.statusCode).toBe(200);
      expect(await toolNames(secret)).toContain("add_note");
    }
  });

  it("leaves the platform's own learning app and platform accounts without an organisation alone", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const device = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student);
    await setRule(owner, "off");
    // The app on the REST API, as its own frontend.
    const rest = await ctx.app.inject({
      method: "GET",
      url: "/v1/me/courses",
      headers: await authHeaders(device.access_token, "GET", "/v1/me/courses"),
    });
    expect(rest.statusCode, rest.body).toBe(200);
    // And on the MCP endpoint, where its token is the app's, not an agent's.
    const viaMcp = await ctx.app.inject({
      method: "POST",
      url: "/v1/mcp",
      headers: await authHeaders(device.access_token, "POST", "/v1/mcp"),
      payload: { jsonrpc: "2.0", id: ++rpcId, method: "tools/list" },
    });
    expect(viaMcp.statusCode, viaMcp.body).toBe(200);

    const learner = await platformAccountSession(ctx);
    const mine = await ctx.app.inject({ method: "GET", url: "/v1/me/agent-rule", headers: bearer(learner.token) });
    expect(mine.json()).toEqual({ organisationRule: null });
    expect((await mcp(await personalToken(learner, "Learning pass phrase 7!"), "tools/list")).statusCode).toBe(200);
  });

  it("leaves the organisation's integration API alone", async () => {
    const owner = await signup(ctx.app);
    const created = await ctx.app.inject({
      method: "POST",
      url: "/v1/integrations/machine-clients",
      headers: bearer(owner.token),
      payload: { name: "n8n", scopes: ["course-runs:read"] },
    });
    expect(created.statusCode, created.body).toBe(201);
    const c = created.json() as { client: { id: string }; secret: string };
    const issued = await ctx.app.inject({
      method: "POST",
      url: "/v1/integration-oauth/token",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: "Basic " + Buffer.from(c.client.id + ":" + c.secret).toString("base64"),
      },
      payload: "grant_type=client_credentials",
    });
    await setRule(owner, "off");
    const runs = await ctx.app.inject({
      method: "GET",
      url: "/v1/integration-api/course-runs",
      headers: bearer(issued.json().access_token as string),
    });
    expect(runs.statusCode, runs.body).toBe(200);
  });

  it("is changed only by those who manage the organisation, each change in its audit log; an agent can only tighten it", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const admin = await addUser(ctx.app, owner, "org_admin");
    expect((await setRule(trainer, "off")).statusCode).toBe(403);
    const read = await ctx.app.inject({ method: "GET", url: "/v1/admin/agent-rule", headers: bearer(trainer.token) });
    expect(read.statusCode).toBe(403);
    expect((await setRule(admin, "nonsense" as AgentRule)).statusCode).toBe(400);

    const changed = await setRule(admin, "read_only");
    expect(changed.statusCode).toBe(200);
    expect(changed.json().changed.byName).toBe("A org_admin");
    // The same rule again changes nothing and logs nothing.
    await setRule(admin, "read_only");
    const audit = await ctx.app.inject({ method: "GET", url: "/v1/admin/audit", headers: bearer(owner.token) });
    const entries = (audit.json().entries as { action: string; details: Record<string, unknown> }[]).filter(
      (e) => e.action === "agent_rule.changed",
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]!.details).toMatchObject({ rule: "read_only", before: "allowed" });

    // The administrator's own agent: read only can't loosen it, …
    const agent = await personalToken(admin);
    const loosen = await call(agent, "set_agent_rule", { rule: "allowed" });
    expect(loosen.json().result.isError).toBe(true);
    // … allowed in full it can tighten it, which ends its own access.
    await setRule(admin, "allowed");
    const tighten = await call(agent, "set_agent_rule", { rule: "off" });
    expect(tighten.json().result.isError).toBeUndefined();
    expect((await mcp(agent, "tools/list")).statusCode).toBe(403);
  });
});
