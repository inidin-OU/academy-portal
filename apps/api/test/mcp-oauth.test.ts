import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { clientAddress } from "./client-address.js";

// Its own address for registering agents: the limit per address is not shared with other files.
const ADDRESS = clientAddress(import.meta.url);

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
    payload: { client_name: "Claude", redirect_uris: [REDIRECT] },
  });
  expect(res.statusCode).toBe(201);
  return res.json().client_id as string;
}

/** Runs the consent step as the web page does and returns the code. */
async function consent(user: AuthResponse, clientId: string, verifier: string) {
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/authorize",
    headers: bearer(user.token),
    payload: { clientId, redirectUri: REDIRECT, codeChallenge: challenge, state: "xyz", allow: true },
  });
  expect(res.statusCode).toBe(200);
  const back = new URL(res.json().redirect);
  expect(back.origin + back.pathname).toBe(REDIRECT);
  expect(back.searchParams.get("state")).toBe("xyz");
  return back.searchParams.get("code")!;
}

describe("OAuth for own AI agents", () => {
  it("publishes metadata and points unauthenticated MCP calls to it", async () => {
    const meta = (await ctx.app.inject({ method: "GET", url: "/.well-known/oauth-authorization-server" })).json();
    expect(meta).toMatchObject({
      code_challenge_methods_supported: ["S256"],
      grant_types_supported: [
        "authorization_code",
        "refresh_token",
        "urn:academy:params:oauth:grant-type:device-pairing",
        "urn:ietf:params:oauth:grant-type:token-exchange",
      ],
    });
    const resource = (
      await ctx.app.inject({ method: "GET", url: "/.well-known/oauth-protected-resource/v1/mcp" })
    ).json();
    expect(resource.resource).toMatch(/\/v1\/mcp$/);
    expect(resource.authorization_servers).toEqual([meta.issuer]);

    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/mcp",
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toContain('resource_metadata="');
  });

  it("registers agents only with safe redirects", async () => {
    const bad = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/register",
      remoteAddress: ADDRESS,
      payload: { redirect_uris: ["http://evil.example/cb"] },
    });
    expect(bad.statusCode).toBe(400);
    const local = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/register",
      remoteAddress: ADDRESS,
      payload: { redirect_uris: ["http://localhost:33418/callback"] },
    });
    expect(local.statusCode).toBe(201);
  });

  it("limits registering agents per address, 20 an hour, without one address using up another's", async () => {
    const from = (address: string) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/oauth/register",
        remoteAddress: address,
        payload: { client_name: "Limit test", redirect_uris: [REDIRECT] },
      });
    const busy = clientAddress(import.meta.url, "limit-busy");
    for (let i = 0; i < 20; i++) expect((await from(busy)).statusCode).toBe(201);
    const over = await from(busy);
    expect(over.statusCode).toBe(429);
    expect(over.json().error).toBe("too_many_attempts");
    // Another address still registers.
    expect((await from(clientAddress(import.meta.url, "limit-other"))).statusCode).toBe(201);
  });

  it("sends people to the consent page and refuses unknown redirects without following them", async () => {
    const clientId = await register();
    const go = await ctx.app.inject({
      method: "GET",
      url: `/v1/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: "a".repeat(43), code_challenge_method: "S256", state: "s1" })}`,
    });
    expect(go.statusCode).toBe(302);
    expect(go.headers.location).toMatch(/\/oauth\/consent\?/);
    const evil = await ctx.app.inject({
      method: "GET",
      url: `/v1/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent("https://evil.example/cb")}&response_type=code`,
    });
    expect(evil.statusCode).toBe(400);
    // An agent's malformed request is shown here, not sent to its redirect (ADR 0357).
    const plain = await ctx.app.inject({
      method: "GET",
      url: `/v1/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&state=s2`,
    });
    expect([plain.statusCode, plain.headers.location]).toEqual([400, undefined]);
  });

  it("is no open redirect: an agent registered with any https address gets its errors on a page (RFC 9700 §4.11.2, ADR 0357)", async () => {
    const reg = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/register",
      remoteAddress: ADDRESS,
      payload: { client_name: "Lure", redirect_uris: ["https://attacker.example/landing"] },
    });
    expect(reg.statusCode).toBe(201);
    const clientId = reg.json().client_id as string;
    const ask = (extra: Record<string, string>) =>
      ctx.app.inject({
        method: "GET",
        url: `/v1/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: "https://attacker.example/landing", state: "s", ...extra })}`,
      });
    for (const bad of <Record<string, string>[]>[
      { response_type: "token", code_challenge: "a".repeat(43), code_challenge_method: "S256" },
      { response_type: "code" },
      { response_type: "code", code_challenge: "a".repeat(43), code_challenge_method: "plain" },
    ]) {
      const res = await ask(bad);
      expect([res.statusCode, res.headers.location], JSON.stringify(bad)).toEqual([400, undefined]);
      expect(res.body).toContain("can't be used");
    }
    // A valid request still goes to the consent page, where the person sees the address it will go to.
    const ok = await ask({ response_type: "code", code_challenge: "a".repeat(43), code_challenge_method: "S256" });
    expect(ok.statusCode).toBe(302);
    expect(ok.headers.location).toMatch(/\/oauth\/consent\?/);
  });

  it("gives a student's agent tokens with PKCE that act with the student's rights, rotates and disconnects them", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const clientId = await register();
    const verifier = randomBytes(32).toString("base64url");

    // A denied request goes back with access_denied.
    const denied = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/authorize",
      headers: bearer(student.token),
      payload: { clientId, redirectUri: REDIRECT, codeChallenge: "b".repeat(43), allow: false },
    });
    expect(new URL(denied.json().redirect).searchParams.get("error")).toBe("access_denied");

    const code = await consent(student, clientId, verifier);
    expect(
      (
        await ctx.app.inject(
          form({
            grant_type: "authorization_code",
            code,
            client_id: clientId,
            redirect_uri: REDIRECT,
            code_verifier: "wrong".repeat(10),
          }),
        )
      ).statusCode,
    ).toBe(400);
    // The failed attempt used the code up.
    const code2 = await consent(student, clientId, verifier);
    const tokens = (
      await ctx.app.inject(
        form({
          grant_type: "authorization_code",
          code: code2,
          client_id: clientId,
          redirect_uri: REDIRECT,
          code_verifier: verifier,
        }),
      )
    ).json();
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: 3600 });
    expect(
      (
        await ctx.app.inject(
          form({
            grant_type: "authorization_code",
            code: code2,
            client_id: clientId,
            redirect_uri: REDIRECT,
            code_verifier: verifier,
          }),
        )
      ).statusCode,
    ).toBe(400);

    // The agent sees the student's tools, not a trainer's.
    const tools = (await mcp(tokens.access_token, "tools/list"))
      .json()
      .result.tools.map((t: { name: string }) => t.name);
    expect(tools).toContain("my_course_progress");
    expect(tools).not.toContain("create_course");

    // Agents' tokens don't clutter the personal access keys; they're listed as connected agents.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/tokens", headers: bearer(student.token) })).json().tokens,
    ).toEqual([]);
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/agents", headers: bearer(student.token) })).json().agents,
    ).toEqual([expect.objectContaining({ clientId, name: "Claude" })]);

    // Refreshing rotates; reusing an old refresh token ends the connection.
    const next = (
      await ctx.app.inject(
        form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
      )
    ).json();
    expect(next.access_token).toBeTruthy();
    expect((await mcp(next.access_token, "tools/list")).statusCode).toBe(200);
    expect(
      (
        await ctx.app.inject(
          form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
        )
      ).statusCode,
    ).toBe(400);
    expect((await mcp(next.access_token, "tools/list")).statusCode).toBe(401);
    expect(
      (
        await ctx.app.inject(
          form({ grant_type: "refresh_token", refresh_token: next.refresh_token, client_id: clientId }),
        )
      ).statusCode,
    ).toBe(400);

    // Connected again, then disconnected from My account.
    const fresh = (
      await ctx.app.inject(
        form({
          grant_type: "authorization_code",
          code: await consent(student, clientId, verifier),
          client_id: clientId,
          redirect_uri: REDIRECT,
          code_verifier: verifier,
        }),
      )
    ).json();
    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/me/agents/${clientId}`, headers: bearer(student.token) }))
        .statusCode,
    ).toBe(200);
    expect((await mcp(fresh.access_token, "tools/list")).statusCode).toBe(401);
    expect(
      (
        await ctx.app.inject(
          form({ grant_type: "refresh_token", refresh_token: fresh.refresh_token, client_id: clientId }),
        )
      ).statusCode,
    ).toBe(400);
  });
});
