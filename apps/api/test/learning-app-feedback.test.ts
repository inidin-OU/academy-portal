import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEARNING_APP_CLIENT_ID, type AuthResponse } from "@academy/contracts";
import { addUser, authHeaders, bearer, createTestApp, pairLearningApp, signup, type TestContext } from "./helpers.js";
import { clientAddress } from "./client-address.js";

// Its own address for registering agents: the limit per address is not shared with other files.
const ADDRESS = clientAddress(import.meta.url);

/** What the learning app needs (ADR 0353): iss always, webcredentials, a reply sent once, "via" in whoami. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({
    learningApp: {
      androidPackage: "com.example.app",
      androidCertSha256: ["AB:CD"],
      iosAppIds: ["TEAM123.com.example.app"],
    },
  });
}, 60_000);
afterAll(() => ctx.close());

/** A paired device's token (ADR 0363), the app's only way in (ADR 0387), narrowed to [scope]. */
async function appToken(user: AuthResponse, scope: string) {
  return (await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, user, scope)).access_token;
}

describe("the learning app team's feedback", () => {
  it("names the issuer on every answer to the redirect address and says so; the app is not asked in the browser at all", async () => {
    const meta = (await ctx.app.inject({ method: "GET", url: "/.well-known/oauth-authorization-server" })).json();
    expect(meta.authorization_response_iss_parameter_supported).toBe(true);
    // The learning app connects only by pairing (ADR 0387): its browser sign-in is refused, not redirected.
    const app = await ctx.app.inject({
      method: "GET",
      url: `/v1/oauth/authorize?${new URLSearchParams({ client_id: LEARNING_APP_CLIENT_ID, redirect_uri: "http://127.0.0.1:45678/app/oauth/callback", response_type: "code" })}`,
    });
    expect(app.statusCode).toBe(400);
    expect(app.headers.location).toBeUndefined();
    expect(app.body).toContain("pairing");

    const agentRedirect = "https://agent.example/callback";
    const reg = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/register",
      remoteAddress: ADDRESS,
      payload: { client_name: "Some agent", redirect_uris: [agentRedirect] },
    });
    const owner = await signup(ctx.app);
    const denied = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/authorize",
      headers: bearer(owner.token),
      payload: {
        clientId: reg.json().client_id,
        redirectUri: agentRedirect,
        codeChallenge: "b".repeat(43),
        allow: false,
      },
    });
    const no = new URL(denied.json().redirect);
    expect(no.searchParams.get("error")).toBe("access_denied");
    expect(no.searchParams.get("iss")).toBe(meta.issuer);
  });

  it("lists the app's passkeys and web sign-in for iOS", async () => {
    const links = (await ctx.app.inject({ method: "GET", url: "/v1/oauth/app-links" })).json();
    expect(links.apple.webcredentials).toEqual({ apps: ["TEAM123.com.example.app"] });
  });

  it("delivers a reply sent again with the same Idempotency-Key once", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const started = await ctx.app.inject({
      method: "POST",
      url: "/v1/inbox",
      headers: bearer(owner.token),
      payload: { recipientIds: [student.user.id], subject: "Hello", body: "Welcome" },
    });
    const conversationId = started.json().id as string;
    const token = await appToken(student, "learn:read messages");

    const send = async () =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/inbox/${conversationId}/messages`,
        headers: {
          ...(await authHeaders(token, "POST", `/v1/inbox/${conversationId}/messages`)),
          "idempotency-key": "reply-abc-12345",
        },
        payload: { body: "Thanks!" },
      });
    const first = await send();
    expect(first.statusCode, first.body).toBeLessThan(300);
    const again = await send();
    expect(again.statusCode).toBe(first.statusCode);
    expect(again.headers["idempotent-replay"]).toBe("true");
    // Through MCP with the same key: still once.
    const viaMcp = await ctx.app.inject({
      method: "POST",
      url: "/v1/mcp",
      headers: await authHeaders(token, "POST", "/v1/mcp"),
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "reply_in_conversation",
          arguments: { conversationId, body: "Thanks!", idempotencyKey: "reply-abc-12345" },
        },
      },
    });
    expect(viaMcp.json().result.isError).toBeUndefined();
    const read = (
      await ctx.app.inject({ method: "GET", url: `/v1/inbox/${conversationId}`, headers: bearer(owner.token) })
    ).json() as { messages: { body: string }[] };
    expect(read.messages.filter((m) => m.body === "Thanks!")).toHaveLength(1);
  });

  it("delivers a reply once when the same key arrives twice at the same time (ADR 0357)", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const started = await ctx.app.inject({
      method: "POST",
      url: "/v1/inbox",
      headers: bearer(owner.token),
      payload: { recipientIds: [student.user.id], subject: "Hello", body: "Welcome" },
    });
    const conversationId = started.json().id as string;
    const token = await appToken(student, "learn:read messages");
    const send = async (key: string, body: string) =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/inbox/${conversationId}/messages`,
        headers: {
          ...(await authHeaders(token, "POST", `/v1/inbox/${conversationId}/messages`)),
          "idempotency-key": key,
        },
        payload: { body },
      });

    const both = await Promise.all([send("reply-race-12345", "At once"), send("reply-race-12345", "At once")]);
    expect(both.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(both.filter((r) => r.headers["idempotent-replay"] === "true")).toHaveLength(1);
    expect(both[0]!.json().id).toBe(both[1]!.json().id);
    const read = (
      await ctx.app.inject({ method: "GET", url: `/v1/inbox/${conversationId}`, headers: bearer(owner.token) })
    ).json() as { messages: { body: string }[] };
    expect(read.messages.filter((m) => m.body === "At once")).toHaveLength(1);

    // A request still running: a retry is told to try again shortly (409), never run a second time.
    await ctx.services.sql`insert into idempotency_keys (tenant_id, user_id, key, route, status_code, response)
      values (${student.user.tenantId}, ${student.user.id}, 'reply-pending-123', ${`POST /v1/inbox/${conversationId}/messages`}, 0, 'null'::jsonb)`;
    const pending = await send("reply-pending-123", "Later");
    expect([pending.statusCode, pending.json().error]).toEqual([409, "idempotency_pending"]);
    // One left by a request that never finished (a node that went down) is taken over after a while.
    await ctx.services
      .sql`update idempotency_keys set created_at = now() - interval '3 minutes' where user_id = ${student.user.id} and key = 'reply-pending-123'`;
    const taken = await send("reply-pending-123", "Later");
    expect(taken.statusCode).toBe(201);
    expect(taken.headers["idempotent-replay"]).toBeUndefined();
  }, 60_000);

  it("says in whoami through which app the request came", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const token = await appToken(student, "learn:read");
    const me = (
      await ctx.app.inject({
        method: "GET",
        url: "/v1/me/account",
        headers: await authHeaders(token, "GET", "/v1/me/account"),
      })
    ).json();
    expect(me.connection).toEqual({
      clientId: LEARNING_APP_CLIENT_ID,
      name: "Learning Companion",
      firstParty: true,
      scopes: ["learn:read"],
    });
    // The rules for the learner, so the app picks its profile: an age group not known yet means the strictest.
    expect(me.learner).toEqual({
      ageGroup: expect.toBeOneOf([null, "under_6", "6_9", "10_13", "14_15", "16_17", "18_plus"]),
      minor: expect.any(Boolean),
      aiAllowed: expect.any(Boolean),
      contentCheck: expect.any(Boolean),
    });
    // The portal's own session names none.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/account", headers: bearer(student.token) })).json()
        .connection,
    ).toBeUndefined();
  });
});
