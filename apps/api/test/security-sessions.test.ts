import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import WebSocket from "ws";
import type { AuthResponse, CreatedAccessToken, MfaChallenge } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  uniqueSlug,
  waitMs,
  type TestContext,
  signupWith as signupAndConfirm,
} from "./helpers.js";
import { revokeSession, revokeTokens, watchSession, type Claims } from "../src/auth/plugin.js";
import { loadUser, sessionIssuer } from "../src/auth/session.js";

// Sign-in and sessions.

let ctx: TestContext;
let wsUrl: string;
beforeAll(async () => {
  ctx = await createTestApp();
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  const address = ctx.app.server.address();
  wsUrl = `ws://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});
afterAll(async () => {
  await ctx.close();
});

const inject = (
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
  token?: string,
  headers: Record<string, string> = {},
) =>
  ctx.app.inject({
    method,
    url,
    ...(payload ? { payload } : {}),
    headers: { ...headers, ...(token ? bearer(token) : {}) },
  });

const PASSWORD = "Sessions test 2fa!";

async function owner() {
  const slug = uniqueSlug("sec");
  const email = `owner@${slug}.test`;
  const res = await signupAndConfirm(ctx.app, {
    tenantName: `Org ${slug}`,
    tenantSlug: slug,
    ownerName: "Olga",
    ownerEmail: email,
    ownerPassword: PASSWORD,
  });
  expect(res.statusCode).toBe(201);
  return { ...(res.json() as AuthResponse), email };
}

const accountOf = async (userId: string) =>
  (await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${userId}`)[0]!.accountId;

async function addPasskey(userId: string) {
  const accountId = await accountOf(userId);
  await ctx.services.sql`
    insert into passkeys (account_id, credential_id, public_key, name)
    values (${accountId}, ${randomBytes(16).toString("base64url")}, ${randomBytes(32)}, 'Laptop')
  `;
}

async function setPasskeys(on: boolean) {
  await ctx.services.sql`
    insert into platform_settings (key, value) values ('passkeys', ${ctx.services.sql.json(on)})
    on conflict (key) do update set value = excluded.value
  `;
}

describe("client address behind the proxy", () => {
  it("counts sign-in attempts per forwarded client address, not per proxy", async () => {
    for (const ip of ["203.0.113.7", "203.0.113.8"]) {
      await inject(
        "POST",
        "/v1/auth/login",
        { email: `nobody-${ip}@example.test`, password: "Wrong password 1!" },
        undefined,
        { "x-forwarded-for": ip },
      );
      expect(await ctx.services.redis.exists(`rl:login-ip:${ip}`)).toBe(1);
    }
  });

  it("believes only the address the proxy appends, not one the client sent along", async () => {
    // nginx appends the address it saw; whatever the client wrote in front of it is ignored.
    await inject("POST", "/v1/auth/login", { email: "spoof@example.test", password: "Wrong password 1!" }, undefined, {
      "x-forwarded-for": "198.51.100.1, 203.0.113.9",
    });
    expect(await ctx.services.redis.exists("rl:login-ip:203.0.113.9")).toBe(1);
    expect(await ctx.services.redis.exists("rl:login-ip:198.51.100.1")).toBe(0);
  });
});

describe("a passkey as the second step", () => {
  it("asks people with a passkey and no authenticator app for the passkey at password sign-in", async () => {
    const o = await owner();
    await addPasskey(o.user.id);
    await setPasskeys(true);
    const res = await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    const challenge = res.json() as MfaChallenge;
    expect(challenge.mfaRequired).toBe(true);
    expect(challenge.methods).toEqual(["passkey"]);
    expect((res.json() as Partial<AuthResponse>).token).toBeUndefined();
  });

  it("still asks for the passkey while passkeys are switched off: the second step never falls away", async () => {
    const o = await owner();
    await addPasskey(o.user.id);
    await setPasskeys(false);
    try {
      const res = await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD });
      expect(res.json()).toMatchObject({ mfaRequired: true, methods: ["passkey"] });
      expect((res.json() as AuthResponse).token).toBeUndefined();
      // It counts as the second step whatever the switch says (two-factor.ts); a recovery code answers it.
      const { twoFactorDeadline } = await import("../src/auth/two-factor.js");
      expect(
        await twoFactorDeadline(
          ctx.services.sql,
          ctx.config.allowSignup,
          await accountOf(o.user.id),
          new Date(),
          new Date(),
        ),
      ).toBeNull();
    } finally {
      await setPasskeys(true);
    }
  });
});

describe("suspended memberships", () => {
  it("get no session, whichever way they come in", async () => {
    const o = await owner();
    const user = (await loadUser(ctx.services.sql, o.user.id))!;
    await ctx.services.sql`update users set suspended_at = now() where id = ${o.user.id}`;
    const issue = sessionIssuer(ctx.app, ctx.services.sql, ctx.services.directory.self.id);
    await expect(issue(user)).rejects.toMatchObject({ statusCode: 403, code: "membership_suspended" });
    await expect(issue(user, { sso: true })).rejects.toMatchObject({ statusCode: 403, code: "membership_suspended" });
  });
});

describe("WebSockets end with the session", () => {
  /** Opens the realtime socket, authenticates, and resolves with "ready" or the close code. */
  const realtime = (token: string) =>
    new Promise<string | number>((resolve) => {
      const ws = new WebSocket(`${wsUrl}/v1/realtime`);
      ws.on("open", () => ws.send(JSON.stringify({ op: "auth", token })));
      ws.on("message", (data) => {
        if ((JSON.parse(String(data)) as { op?: string }).op === "ready") {
          resolve("ready");
          ws.close();
        }
      });
      ws.on("close", (code) => resolve(code));
    });

  it("refuses a token revoked by signing out everywhere, though it hasn't expired", async () => {
    const o = await owner();
    expect(await realtime(o.token)).toBe("ready");
    await revokeTokens(ctx.services.redis, o.user.id);
    expect(await realtime(o.token)).toBe(4401);
  });

  it("closes an open connection once its session is revoked", async () => {
    const o = await owner();
    const claims = ctx.app.jwt.verify<Claims>(o.token);
    let closed = false;
    const stop = watchSession(ctx.app, claims, () => (closed = true), 20);
    try {
      await new Promise((r) => setTimeout(r, 80));
      expect(closed).toBe(false);
      await revokeTokens(ctx.services.redis, o.user.id);
      await expect.poll(() => closed, { timeout: waitMs(5000) }).toBe(true);
    } finally {
      stop();
    }
  });
});

describe("open sockets learn of a revocation at once", () => {
  const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it("closes within a moment, not at the next minute, when the person is locked out", async () => {
    const o = await owner();
    const claims = ctx.app.jwt.verify<Claims>(o.token);
    let closed = false;
    // The real interval (a minute): only the announcement over Redis can close it in time.
    const stop = watchSession(ctx.app, claims, () => (closed = true));
    try {
      await settle(100);
      expect(closed).toBe(false);
      await revokeTokens(ctx.services.redis, o.user.id);
      for (let i = 0; i < 30 && !closed; i++) await settle(50);
      expect(closed).toBe(true);
    } finally {
      stop();
    }
  });

  it("leaves other people's sockets open", async () => {
    const a = await owner();
    const b = await owner();
    let closed = false;
    const stop = watchSession(ctx.app, ctx.app.jwt.verify<Claims>(b.token), () => (closed = true));
    try {
      await revokeTokens(ctx.services.redis, a.user.id);
      await settle(400);
      expect(closed).toBe(false);
    } finally {
      stop();
    }
  });

  it("ends a socket of one sign-in when that sign-in signs out", async () => {
    const o = await owner();
    const claims = ctx.app.jwt.verify<Claims & { exp?: number }>(o.token);
    let closed = false;
    const stop = watchSession(ctx.app, claims, () => (closed = true));
    try {
      await revokeSession(ctx.services.redis, claims);
      for (let i = 0; i < 30 && !closed; i++) await settle(50);
      expect(closed).toBe(true);
    } finally {
      stop();
    }
  });
});

describe("a new password ends tokens and connected agents", () => {
  it("revokes the access tokens of every membership when the password changes", async () => {
    const o = await owner();
    const created = await inject("POST", "/v1/me/tokens", { name: "Assistant", password: PASSWORD }, o.token);
    expect(created.statusCode).toBe(201);
    const { token } = created.json() as CreatedAccessToken;
    const changed = await inject(
      "PUT",
      "/v1/me/password",
      { current: PASSWORD, password: "Another password 2!" },
      o.token,
    );
    expect(changed.statusCode).toBe(200);
    const [row] = await ctx.services.sql<
      { revokedAt: Date | null }[]
    >`select revoked_at from access_tokens where id = ${token.id}`;
    expect(row!.revokedAt).not.toBeNull();
  });
});
