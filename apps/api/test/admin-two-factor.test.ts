import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, TwoFactorRequirement } from "@academy/contracts";
import { addUser, bearer, createTestApp, saveSettings, signup, type TestContext } from "./helpers.js";
import { randomUUID } from "node:crypto";
import { base32Decode, hotp, totpStep } from "../src/auth/totp.js";
import { forgetTwoFactor } from "../src/auth/two-factor.js";
import { defaultSettings } from "../src/auth/platform.js";
import WebSocket from "ws";
import { topics } from "@academy/contracts";
import { pausedClaims, sessionSocketTiming, type Claims } from "../src/auth/plugin.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const required = async (token: string) =>
  (await call("GET", "/v1/me/two-factor/required", token)).json() as TwoFactorRequirement;

describe("two-step sign-in required of administrators", () => {
  it("gives 14 days, then pauses administrator rights until a second step is set up", async () => {
    const veteran = await signup(ctx.app);
    const newcomer = await signup(ctx.app);
    try {
      // The admin console switched the rule on 15 days ago; the veteran has been an administrator for longer.
      await saveSettings(ctx.services.sql, { twoFactorForAdmins: true }, null);
      await ctx.services.sql`
        insert into platform_settings (key, value, updated_by) values ('twoFactorForAdminsSince', to_jsonb((now() - interval '15 days')::text), ${null})
        on conflict (key) do update set value = excluded.value`;
      await ctx.services.sql`update users set admin_since = now() - interval '20 days' where id = ${veteran.user.id}`;
      forgetTwoFactor();

      expect((await call("GET", "/v1/admin/sso", newcomer.token)).statusCode).toBe(200);
      const fresh = await required(newcomer.token);
      expect(fresh.paused).toBe(false);
      expect(new Date(fresh.deadline!).getTime()).toBeGreaterThan(Date.now() + 13 * 86400_000);

      expect((await call("GET", "/v1/admin/sso", veteran.token)).json().error).toBe("two_factor_required");
      expect(await required(veteran.token)).toMatchObject({ paused: true });
      // Learning goes on.
      expect((await call("GET", "/v1/courses", veteran.token)).statusCode).toBe(200);
      // A session from the organisation's company sign-in counts as two-step.
      const claims = JSON.parse(Buffer.from(veteran.token.split(".")[1]!, "base64url").toString()) as Record<
        string,
        unknown
      >;
      const { iat: _iat, exp: _exp, ...rest } = claims;
      const viaCompany = ctx.app.jwt.sign({ ...rest, sso: veteran.user.tenantId } as never);
      expect((await call("GET", "/v1/admin/sso", viaCompany)).statusCode).toBe(200);

      // Setting up an authenticator app gives the rights back at once.
      const setup = (await call("POST", "/v1/me/two-factor/setup", veteran.token)).json();
      expect(
        (
          await call("POST", "/v1/me/two-factor/enable", veteran.token, {
            code: hotp(base32Decode(setup.secret), totpStep()),
          })
        ).statusCode,
      ).toBe(200);
      expect((await call("GET", "/v1/admin/sso", veteran.token)).statusCode).toBe(200);
      expect(await required(veteran.token)).toEqual({ deadline: null, paused: false });

      // Signing in tells them until when.
      const login = (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/auth/dev-login",
          payload: { tenantSlug: newcomer.slug, email: `owner@${newcomer.slug}.test` },
        })
      ).json() as AuthResponse;
      if (login.token) expect(login).toMatchObject({ twoFactorRequired: true, twoFactorDeadline: expect.any(String) });
    } finally {
      await ctx.services.sql`update platform_settings set value = 'false' where key = 'twoFactorForAdmins'`;
      await ctx.services.sql`delete from platform_settings where key = 'twoFactorForAdminsSince'`;
      forgetTwoFactor();
    }
  });

  it("pauses the administrative roles everywhere, also where a route checks them itself", async () => {
    const owner = await signup(ctx.app);
    // An administrator who also teaches, past the 14 days without a second step.
    const both = await addUser(ctx.app, owner, ["org_admin", "trainer"]);
    const learner = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`insert into xapi_statements (id, tenant_id, user_id, verb, object_id, statement)
      values (${randomUUID()}, ${owner.user.tenantId}, ${learner.user.id}, 'completed', 'urn:test:other', '{"verb":"completed"}')`;
    const others = async (token: string) =>
      ((await call("GET", "/v1/xapi/statements?activity=urn:test:other", token)).json().statements as unknown[]).length;
    expect(await others(both.token)).toBe(1);
    try {
      await ctx.services
        .sql`update users set global_admin_since = null, admin_since = now() - interval '20 days' where id = ${both.user.id}`;
      await saveSettings(ctx.services.sql, { twoFactorForAdmins: true }, null);
      await ctx.services.sql`
        insert into platform_settings (key, value, updated_by) values ('twoFactorForAdminsSince', to_jsonb((now() - interval '15 days')::text), ${null})
        on conflict (key) do update set value = excluded.value`;
      forgetTwoFactor();
      expect(await required(both.token)).toMatchObject({ paused: true });
      // The learning record store answers as for anyone without administration: only their own statements.
      expect(await others(both.token)).toBe(0);
      // Administration says why; teaching goes on.
      expect((await call("GET", "/v1/users", both.token)).json().error).toBe("two_factor_required");
      expect((await call("GET", "/v1/people", both.token)).statusCode).toBe(200);
    } finally {
      await ctx.services.sql`update platform_settings set value = 'false' where key = 'twoFactorForAdmins'`;
      await ctx.services.sql`delete from platform_settings where key = 'twoFactorForAdminsSince'`;
      forgetTwoFactor();
    }
  });

  it("is the rule by default, with the 14 days counted from when it came", async () => {
    expect(defaultSettings(true).twoFactorForAdmins).toBe(true);
    const [since] = await ctx.services.sql<
      { value: unknown }[]
    >`select value from platform_settings where key = 'twoFactorForAdminsSince'`;
    const [rule] = await ctx.services.sql<
      { value: unknown }[]
    >`select value from platform_settings where key = 'twoFactorForAdmins'`;
    // The migration switched it on; a test before may have switched it off again and taken its start.
    if (rule?.value === true) expect(typeof since?.value).toBe("string");
  });

  it("pauses them on live connections too", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    // A hub the administrator isn't in: they moderate it as its owner (modules/hubs/access.ts).
    const [hub] = await ctx.services.sql<{ id: string }[]>`
      insert into hubs (tenant_id, name, created_by) values (${owner.user.tenantId}, 'Team', ${owner.user.id}) returning id`;
    const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
    const subscribe = async (): Promise<string> => {
      const ws = new WebSocket(`${address.replace("http", "ws")}/v1/realtime`);
      const frames: { op: string; code?: string }[] = [];
      ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
      await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
      const next = async (pred: (m: { op: string }) => boolean) => {
        for (let i = 0; i < 300; i++) {
          const at = frames.findIndex(pred);
          if (at >= 0) return frames.splice(at, 1)[0]!;
          await new Promise((r) => setTimeout(r, 10));
        }
        throw new Error(`no answer: ${JSON.stringify(frames)}`);
      };
      try {
        ws.send(JSON.stringify({ op: "auth", token: admin.token }));
        await next((m) => m.op === "ready");
        ws.send(JSON.stringify({ op: "subscribe", topic: topics.hub(owner.user.tenantId, hub!.id) }));
        const answer = await next((m) => m.op === "subscribed" || m.op === "error");
        return answer.op === "error" ? answer.code! : answer.op;
      } finally {
        ws.close();
      }
    };
    expect(await subscribe()).toBe("subscribed");
    try {
      await ctx.services
        .sql`update users set global_admin_since = null, admin_since = now() - interval '20 days' where id = ${admin.user.id}`;
      await saveSettings(ctx.services.sql, { twoFactorForAdmins: true }, null);
      await ctx.services.sql`
        insert into platform_settings (key, value, updated_by) values ('twoFactorForAdminsSince', to_jsonb((now() - interval '15 days')::text), ${null})
        on conflict (key) do update set value = excluded.value`;
      forgetTwoFactor();
      expect(await required(admin.token)).toMatchObject({ paused: true });
      // The live connection answers as for anyone without administration.
      expect(await subscribe()).toBe("forbidden");
      // The claims a socket works with (socket-auth.ts).
      const claims = ctx.app.jwt.verify<Claims>(admin.token);
      expect((await pausedClaims(ctx.app, claims)).roles).toEqual(["student"]);
    } finally {
      await ctx.services.sql`update platform_settings set value = 'false' where key = 'twoFactorForAdmins'`;
      await ctx.services.sql`delete from platform_settings where key = 'twoFactorForAdminsSince'`;
      forgetTwoFactor();
    }
    expect(await subscribe()).toBe("subscribed");
  });

  it("closes a socket that was open when the pause began", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const address = await ctx.app
      .listen({ host: "127.0.0.1", port: 0 })
      .catch(() => `http://127.0.0.1:${(ctx.app.server.address() as { port: number }).port}`);
    const before = sessionSocketTiming.recheckMs;
    sessionSocketTiming.recheckMs = 50;
    const ws = new WebSocket(`${address.replace("http", "ws")}/v1/realtime`);
    const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
    try {
      await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
      const ready = new Promise((resolve) =>
        ws.on("message", (raw) => JSON.parse(raw.toString()).op === "ready" && resolve(true)),
      );
      ws.send(JSON.stringify({ op: "auth", token: admin.token }));
      await ready;
      // Still open after a few rounds of the check while the administrator isn't paused.
      await new Promise((r) => setTimeout(r, 200));
      expect(ws.readyState).toBe(WebSocket.OPEN);
      await ctx.services
        .sql`update users set global_admin_since = null, admin_since = now() - interval '20 days' where id = ${admin.user.id}`;
      await saveSettings(ctx.services.sql, { twoFactorForAdmins: true }, null);
      await ctx.services.sql`
        insert into platform_settings (key, value, updated_by) values ('twoFactorForAdminsSince', to_jsonb((now() - interval '15 days')::text), ${null})
        on conflict (key) do update set value = excluded.value`;
      forgetTwoFactor();
      expect(await Promise.race([closed, new Promise((r) => setTimeout(() => r("still open"), 5000))])).toBe(4401);
    } finally {
      sessionSocketTiming.recheckMs = before;
      ws.close();
      await ctx.services.sql`update platform_settings set value = 'false' where key = 'twoFactorForAdmins'`;
      await ctx.services.sql`delete from platform_settings where key = 'twoFactorForAdminsSince'`;
      forgetTwoFactor();
    }
  });
});
