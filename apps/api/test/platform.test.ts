import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse, PlatformSettings } from "@academy/contracts";
import { bearer, createTestApp, saveSettings, signup, type TestContext } from "./helpers.js";
import { hashPassword } from "../src/auth/passwords.js";
import { loadSettings } from "../src/auth/platform.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const inject = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, token?: string) =>
  ctx.app.inject({ method, url, ...(payload ? { payload } : {}), ...(token ? { headers: bearer(token) } : {}) });

const PASSWORD = "Platform pass phrase 7!";

/** Someone who runs the platform and belongs to no organisation. */
async function platformAdmin() {
  const email = `ops-${randomBytes(4).toString("hex")}@platform.test`;
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, password_hash, email_verified_at) values (${email}, 'Petra Platform', ${await hashPassword(PASSWORD)}, now()) returning id
  `;
  const session = (await inject("POST", "/v1/auth/login", { email, password: PASSWORD })).json() as AuthResponse;
  return { accountId: a!.id, email, session };
}

describe("platform accounts", () => {
  it("sign in without any organisation", async () => {
    const { session } = await platformAdmin();
    expect(session).toMatchObject({ kind: "account", user: { tenantId: "", roles: [] } });
    // Organisation routes refuse a session without one.
    const courses = await inject("GET", "/v1/courses", undefined, session.token);
    expect(courses.statusCode).toBe(403);
    expect(courses.json().error).toBe("no_organisation");
    // Their own account still works.
    const account = (await inject("GET", "/v1/me/account", undefined, session.token)).json();
    expect(account).toMatchObject({ organisation: null, hasPassword: true });
    expect((await inject("PATCH", "/v1/me", { locale: "de" }, session.token)).json().user.locale).toBe("de");
  });

  it("set which ways of signing in the portal offers", async () => {
    // The admin console writes platform_settings; the portal follows them.
    const { accountId } = await platformAdmin();
    const before = await loadSettings(ctx.services.sql, ctx.config.allowSignup);
    const save = async (changes: Partial<PlatformSettings>) => {
      if (
        changes.twoFactorForAdmins === true &&
        !(await loadSettings(ctx.services.sql, ctx.config.allowSignup)).twoFactorForAdmins
      ) {
        // The 14 days administrators get to set up a second step count from switching the rule on.
        await ctx.services.sql`
          insert into platform_settings (key, value, updated_by) values ('twoFactorForAdminsSince', ${ctx.services.sql.json(new Date().toISOString())}, ${accountId})
          on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      }
      await saveSettings(ctx.services.sql, changes, accountId);
    };
    try {
      await save({ magicLink: false, signupOrganisations: false });
      expect((await inject("GET", "/v1/auth/methods")).json()).toMatchObject({ magicLink: false, signup: false });
      expect((await inject("POST", "/v1/auth/magic-link", { email: "a@b.test" })).json().error).toBe("method_disabled");
      const org = await inject("POST", "/v1/tenants", {
        tenantName: "Closed",
        tenantSlug: `closed-${randomBytes(3).toString("hex")}`,
        ownerName: "C",
        ownerEmail: `c-${randomBytes(3).toString("hex")}@x.test`,
      });
      expect(org.json().error).toBe("signup_disabled");

      // Administrators without two-step sign-in are sent to set it up.
      await save({ signupOrganisations: true, twoFactorForAdmins: true });
      const owner = await signup(ctx.app);
      expect(owner.twoFactorRequired).toBe(true);
    } finally {
      await save(before);
    }
    expect((await inject("GET", "/v1/auth/methods")).json()).toMatchObject({ magicLink: true });
  });
});
