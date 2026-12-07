import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { clearLimit } from "../src/auth/ratelimit.js";
import { LEARNERS, PASSWORD, PEOPLE, START_PASSWORD, seedRoleTests } from "../scripts/role-test-seed.js";
import { bearer, createTestApp, type TestContext, signupWith as signupAndConfirm } from "./helpers.js";

let ctx: TestContext, api: string;
const tag = `-${randomBytes(3).toString("hex")}`;
const at = (email: string) => email.replace(/\.test$/, `${tag}.test`);
beforeAll(async () => {
  ctx = await createTestApp();
  api = await ctx.app.listen({ port: 0, host: "127.0.0.1" });
}, 60_000);
afterAll(async () => {
  await ctx.close();
});

const devLogin = (tenantSlug: string, email: string) =>
  ctx.app.inject({ method: "POST", url: "/v1/auth/dev-login", payload: { tenantSlug, email: at(email) } });
const login = (email: string, password: string) =>
  ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: at(email), password } });

describe("the role-test cast (docs/testing/role-scenarios.md)", () => {
  it("creates every account with its roles once, and a second run changes nothing", async () => {
    // The suite shares Redis and one address: other files' sign-ins and registrations don't count here.
    await clearLimit(ctx.services.redis, "login-ip:127.0.0.1");
    await clearLimit(ctx.services.redis, "register-ip:127.0.0.1");
    expect(await seedRoleTests(api, ctx.services.sql, tag)).toBe(true);
    expect(await seedRoleTests(api, ctx.services.sql, tag)).toBe(false);

    for (const p of [{ email: "owner@rollen.test", roles: ["global_admin", "trainer"] }, ...PEOPLE]) {
      const res = await devLogin(`rollen${tag}`, p.email);
      expect(res.statusCode, p.email).toBe(200);
      expect([...(res.json() as AuthResponse).user.roles].sort(), p.email).toEqual([...p.roles].sort());
    }
    // The trainer's account in the second organisation is another account.
    const here = (await devLogin(`rollen${tag}`, "trainer@rollen.test")).json() as AuthResponse;
    const there = (await devLogin(`zweite${tag}`, "trainer@rollen.test")).json() as AuthResponse;
    expect(there.user.id).not.toBe(here.user.id);
    expect(there.user.tenantId).not.toBe(here.user.tenantId);

    await clearLimit(ctx.services.redis, "login-ip:127.0.0.1");
    expect((await login("neu@lernen.test", START_PASSWORD)).json().error).toBe("password_change_required");

    for (const l of LEARNERS) {
      const res = await login(l.email, PASSWORD);
      expect(res.statusCode, l.email).toBe(200);
      // Platform accounts: on their own, or at the organisation whose course they took.
      expect(["account", "learner"], l.email).toContain((res.json() as AuthResponse).kind);
      const premium = await ctx.app.inject({
        method: "GET",
        url: "/v1/premium",
        headers: bearer((res.json() as AuthResponse).token),
      });
      expect(premium.json().active, l.email).toBe(l.email.startsWith("pro@"));
    }
  }, 120_000);

  it("refuses to go on from a run that stopped half-way", async () => {
    // As if the first run had failed right after creating the organisation.
    const half = `-${randomBytes(3).toString("hex")}`;
    await clearLimit(ctx.services.redis, "register-ip:127.0.0.1");
    const res = await signupAndConfirm(ctx.app, {
      tenantName: "Rollen-Test GmbH",
      tenantSlug: `rollen${half}`,
      ownerName: "Gustav Global-Admin",
      ownerEmail: `owner@rollen${half}.test`,
    });
    expect(res.statusCode).toBeLessThan(300);
    await expect(seedRoleTests(api, ctx.services.sql, half)).rejects.toThrow(/incomplete/);
  });
});
