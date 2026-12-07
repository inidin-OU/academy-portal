import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, Role, TwoFactorRequirement } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { forgetTwoFactor } from "../src/auth/two-factor.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (who: AuthResponse, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

describe("separated duties in an organisation (ADR 0135)", () => {
  it("makes whoever registers the organisation its global administrator", async () => {
    const owner = await signup(ctx.app);
    expect(owner.user.roles).toEqual(["global_admin", "trainer"]);
  });

  it("opens finances to accounting, people development to HR, and running the organisation to administrators", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const accounting = await addUser(ctx.app, owner, "accounting");
    const hr = await addUser(ctx.app, owner, "hr");
    const status = async (who: AuthResponse, url: string) => (await call(who, "GET", url)).statusCode;

    for (const url of ["/v1/admin/plan", "/v1/admin/payments", "/v1/admin/vouchers", "/v1/admin/orders"]) {
      expect(await status(accounting, url), url).toBe(200);
      expect(await status(admin, url), url).toBe(403);
      expect(await status(hr, url), url).toBe(403);
      expect(await status(owner, url), url).toBe(200);
    }
    for (const url of ["/v1/rules", "/v1/compliance"]) {
      expect(await status(hr, url), url).toBe(200);
      expect(await status(admin, url), url).toBe(403);
      expect(await status(accounting, url), url).toBe(403);
      expect(await status(owner, url), url).toBe(200);
    }
    for (const url of ["/v1/admin/organisation", "/v1/admin/sso", "/v1/users"]) {
      expect(await status(admin, url), url).toBe(200);
      expect(await status(accounting, url), url).toBe(403);
      expect(await status(hr, url), url).toBe(403);
    }
    // HR sees the teams and their employment data, but doesn't create teams.
    expect(await status(hr, "/v1/teams")).toBe(200);
    expect(await status(hr, "/v1/admin/employment")).toBe(200);
    expect((await call(hr, "POST", "/v1/teams", { name: "Sales" })).statusCode).toBe(403);
  });

  it("lets only a global administrator hand out global administrator, accounting and HR", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const learner = await addUser(ctx.app, owner, "student");
    const accounting = await addUser(ctx.app, owner, "accounting");
    const roles = (who: AuthResponse, target: AuthResponse, to: Role[]) =>
      call(who, "PATCH", `/v1/users/${target.user.id}`, { roles: to });

    for (const to of [["accounting"], ["hr"], ["global_admin"]] as Role[][]) {
      expect((await roles(admin, learner, to)).json().error, to.join()).toBe("global_admin_only");
      expect(
        (
          await call(admin, "POST", "/v1/users", { email: `x-${to.join()}@${owner.slug}.test`, name: "X", roles: to })
        ).json().error,
      ).toBe("global_admin_only");
    }
    // Administrators still hand out the other roles, administrator included.
    expect((await roles(admin, learner, ["student", "trainer"])).statusCode).toBe(200);
    expect((await roles(admin, learner, ["org_admin"])).statusCode).toBe(200);
    // Nor do they change, erase or reset someone holding a privileged role.
    expect((await roles(admin, accounting, ["accounting", "student"])).json().error).toBe("global_admin_only");
    expect((await roles(admin, owner, ["global_admin"])).json().error).toBe("global_admin_only");
    expect((await call(admin, "DELETE", `/v1/admin/users/${accounting.user.id}`)).json().error).toBe(
      "global_admin_only",
    );
    expect((await call(admin, "POST", `/v1/users/${accounting.user.id}/password-reset`)).json().error).toBe(
      "global_admin_only",
    );

    // The global administrator does all of it.
    expect((await roles(owner, admin, ["org_admin", "hr"])).statusCode).toBe(200);
    expect((await roles(owner, accounting, ["student"])).statusCode).toBe(200);
  });

  it("lets an organisation appoint a co-administrator itself, without the platform's team, and keeps at least one", async () => {
    const owner = await signup(ctx.app);
    const member = await addUser(ctx.app, owner, "student");
    const promoted = await call(owner, "PATCH", `/v1/users/${member.user.id}`, { roles: ["global_admin"] });
    expect(promoted.statusCode, promoted.body).toBe(200);
    // A change ends the person's sessions by the second: the new one is signed a moment later.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    // Roles are in the token: the co-administrator signs in again and is a global administrator in full.
    const co = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/auth/dev-login",
        payload: { tenantSlug: owner.slug, email: member.user.email },
      })
    ).json() as AuthResponse;
    expect(co.user.roles).toEqual(["global_admin"]);
    // They appoint the next one, and may take the first one's role, since another is left.
    const third = await addUser(ctx.app, owner, "student");
    expect((await call(co, "PATCH", `/v1/users/${third.user.id}`, { roles: ["global_admin"] })).statusCode).toBe(200);
    expect((await call(co, "PATCH", `/v1/users/${owner.user.id}`, { roles: ["org_admin"] })).statusCode).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    // At least one global administrator stays: the last two can take each other's role only until one is left.
    const thirdIn = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/auth/dev-login",
        payload: { tenantSlug: owner.slug, email: third.user.email },
      })
    ).json() as AuthResponse;
    expect((await call(thirdIn, "PATCH", `/v1/users/${member.user.id}`, { roles: ["student"] })).statusCode).toBe(200);
    const last = await call(thirdIn, "PATCH", `/v1/users/${third.user.id}`, { roles: ["org_admin"] });
    expect(last.statusCode).toBe(409);
    expect(last.json().error).toBe("last_admin");
  });

  it("ends a session signed before the person gained an administrative role, so the next one brings it", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    expect((await call(admin, "GET", "/v1/admin/plan")).statusCode).toBe(403);
    // Roles given outside the API (a migration, a directory sync) don't sign anyone out themselves.
    await ctx.services.sql`update users set roles = array['org_admin', 'accounting'] where id = ${admin.user.id}`;
    await ctx.services
      .sql`update users set roles_changed_at = now() + interval '2 seconds' where id = ${admin.user.id}`;
    const stale = await call(admin, "GET", "/v1/admin/plan");
    expect(stale.statusCode).toBe(401);
    expect(stale.json().error).toBe("unauthenticated");
    const again = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/auth/dev-login",
        payload: { tenantSlug: owner.slug, email: admin.user.email },
      })
    ).json() as AuthResponse;
    expect(again.user.roles).toEqual(["org_admin", "accounting"]);
    await ctx.services
      .sql`update users set roles_changed_at = now() - interval '2 seconds' where id = ${admin.user.id}`;
    expect((await call(again, "GET", "/v1/admin/plan")).statusCode).toBe(200);

    // Roles taken away need no new session: the current ones apply at once.
    const learner = await addUser(ctx.app, owner, "org_admin");
    await ctx.services.sql`update users set roles = array['student'] where id = ${learner.user.id}`;
    await ctx.services
      .sql`update users set roles_changed_at = now() + interval '2 seconds' where id = ${learner.user.id}`;
    expect((await call(learner, "GET", "/v1/admin/sso")).statusCode).toBe(403);
  });

  it("always asks a global administrator for a second step, after 14 days", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const required = async (who: AuthResponse) =>
      (await call(who, "GET", "/v1/me/two-factor/required")).json() as TwoFactorRequirement;

    // Without the platform's rule (it is on by default; switched off here), only the global
    // administrator has a deadline.
    const [rule] = await ctx.services.sql<
      { value: unknown }[]
    >`select value from platform_settings where key = 'twoFactorForAdmins'`;
    await ctx.services.sql`insert into platform_settings (key, value) values ('twoFactorForAdmins', 'false'::jsonb)
      on conflict (key) do update set value = 'false'::jsonb`;
    forgetTwoFactor();
    try {
      const due = await required(owner);
      expect(due.paused).toBe(false);
      expect(new Date(due.deadline!).getTime()).toBeGreaterThan(Date.now() + 13 * 86400_000);
      expect(await required(admin)).toEqual({ deadline: null, paused: false });

      await ctx.services
        .sql`update users set global_admin_since = now() - interval '15 days' where id = ${owner.user.id}`;
      forgetTwoFactor();
      expect(await required(owner)).toMatchObject({ paused: true });
      expect((await call(owner, "GET", "/v1/admin/organisation")).json().error).toBe("two_factor_required");
      expect((await call(owner, "GET", "/v1/admin/plan")).json().error).toBe("two_factor_required");
      // Learning and teaching go on.
      expect((await call(owner, "GET", "/v1/courses")).statusCode).toBe(200);
      // Administrators of the organisation keep working.
      expect((await call(admin, "GET", "/v1/admin/organisation")).statusCode).toBe(200);
    } finally {
      await ctx.services
        .sql`update platform_settings set value = ${ctx.services.sql.json((rule?.value ?? true) as never)} where key = 'twoFactorForAdmins'`;
      forgetTwoFactor();
    }
  });
});
