import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, platformAccountSession, type TestContext } from "./helpers.js";
import { clientAddress } from "./client-address.js";

// Its own address for registering agents: the limit per address is not shared with other files.
const ADDRESS = clientAddress(import.meta.url);

/** OAuth for platform accounts: free learners connect an agent or the learning app (ADR 0342). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const REDIRECT = "http://127.0.0.1:47123/callback";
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
const toolNames = async (token: string) =>
  ((await mcp(token, "tools/list")).json().result.tools as { name: string }[]).map((t) => t.name);

async function register() {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/register",
    remoteAddress: ADDRESS,
    payload: { client_name: "Learning app", redirect_uris: [REDIRECT] },
  });
  expect(res.statusCode).toBe(201);
  return res.json().client_id as string;
}

async function connect(session: AuthResponse, clientId: string, scope?: string) {
  const verifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(verifier).digest("base64url");
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/authorize",
    headers: bearer(session.token),
    payload: { clientId, redirectUri: REDIRECT, codeChallenge, allow: true, ...(scope ? { scope } : {}) },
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

describe("OAuth for free learners", () => {
  it("connects a platform account, acts as it, rotates, lists and disconnects", async () => {
    const learner = await platformAccountSession(ctx);
    const clientId = await register();
    const tokens = await connect(learner, clientId);
    expect(tokens.scope).toBe("mcp");

    // The agent acts as the platform account.
    const who = (await mcp(tokens.access_token, "tools/call", { name: "whoami", arguments: {} })).json();
    expect(who.result.isError).toBeUndefined();
    expect(JSON.stringify(who.result.structuredContent)).toContain(learner.user.email);

    // Not among the personal access keys; listed as a connected agent.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/tokens", headers: bearer(learner.token) })).json().tokens,
    ).toEqual([]);
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/agents", headers: bearer(learner.token) })).json().agents,
    ).toEqual([expect.objectContaining({ clientId, name: "Learning app", scopes: ["mcp"] })]);

    // Refreshing rotates; reusing an old refresh token ends the connection.
    const next = (
      await ctx.app.inject(
        form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
      )
    ).json();
    expect((await mcp(next.access_token, "tools/list")).statusCode).toBe(200);
    expect(
      (
        await ctx.app.inject(
          form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
        )
      ).statusCode,
    ).toBe(400);
    expect((await mcp(next.access_token, "tools/list")).statusCode).toBe(401);

    // Connected again, then the app signs out (RFC 7009).
    const again = await connect(learner, clientId);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/oauth/revoke", payload: { token: again.access_token } }))
        .statusCode,
    ).toBe(200);
    expect((await mcp(again.access_token, "tools/list")).statusCode).toBe(401);
    expect(
      (
        await ctx.app.inject(
          form({ grant_type: "refresh_token", refresh_token: again.refresh_token, client_id: clientId }),
        )
      ).statusCode,
    ).toBe(400);

    // And disconnected from My account.
    const third = await connect(learner, clientId);
    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/me/agents/${clientId}`, headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(200);
    expect((await mcp(third.access_token, "tools/list")).statusCode).toBe(401);
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/agents", headers: bearer(learner.token) })).json().agents,
    ).toEqual([]);
  });

  it("holds a free learner's agent to the scopes allowed", async () => {
    const learner = await platformAccountSession(ctx);
    const clientId = await register();
    const reading = await connect(learner, clientId, "learn:read");
    expect(reading.scope).toBe("learn:read");
    const names = await toolNames(reading.access_token);
    expect(names).toContain("whoami");
    expect(names).not.toContain("list_messages");
    expect(names).not.toContain("add_note");
    const blocked = (
      await mcp(reading.access_token, "tools/call", {
        name: "call_tool",
        arguments: { name: "premium_checkout", arguments: {} },
      })
    ).json();
    expect(blocked.result.isError).toBe(true);
  });

  it("ends a free learner's agents when they sign out everywhere", async () => {
    const learner = await platformAccountSession(ctx);
    const clientId = await register();
    const tokens = await connect(learner, clientId);
    const out = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/sign-out-everywhere",
      headers: bearer(learner.token),
    });
    expect([200, 204]).toContain(out.statusCode);
    expect((await mcp(tokens.access_token, "tools/list")).statusCode).toBe(401);
    expect(
      (
        await ctx.app.inject(
          form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
        )
      ).statusCode,
    ).toBe(400);
  });
});
