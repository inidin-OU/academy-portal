import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// The platform's setting for this file only (see "follows the platform setting"): the database is shared.
const signupOff = vi.hoisted(() => ({ on: false }));
vi.mock("../src/auth/platform.js", async (original) => {
  const m = await original<typeof import("../src/auth/platform.js")>();
  return {
    ...m,
    loadSettings: async (...args: Parameters<typeof m.loadSettings>) => {
      const settings = await m.loadSettings(...args);
      return signupOff.on ? { ...settings, signupStudents: false } : settings;
    },
  };
});
import { randomBytes } from "node:crypto";
import type { AuthResponse, MyLearningOrganisation } from "@academy/contracts";
import { bearer, createTestApp, publishOrganisation, signup, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { hashPassword } from "../src/auth/passwords.js";
import { loadSettings } from "../src/auth/platform.js";

let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const inject = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, token?: string) =>
  ctx.app.inject({ method, url, ...(payload ? { payload } : {}), ...(token ? { headers: bearer(token) } : {}) });
const linkIn = (to: string) => {
  const mail = mailer.last(to)!;
  expect(mail).toBeDefined();
  return { mail, token: decodeURIComponent(/#token=([^\s"<]+)/.exec(mail.text)![1]!) };
};
const PASSWORD = "Student pass phrase 7!";

async function student() {
  const email = `student-${randomBytes(4).toString("hex")}@example.com`;
  expect((await inject("POST", "/v1/accounts", { name: "Sam Student", email, locale: "en" })).statusCode).toBe(202);
  const { mail, token } = linkIn(email);
  expect(mail.text).toContain("/auth/welcome#token=");
  const session = (await inject("POST", "/v1/accounts/confirm", { token, password: PASSWORD })).json() as AuthResponse;
  return { email, session };
}

describe("students on the platform", () => {
  it("sign up with name and email, confirm by link and choose a password", async () => {
    const { email, session } = await student();
    expect(session).toMatchObject({ kind: "account", user: { email, name: "Sam Student", tenantId: "", roles: [] } });
    expect((await inject("GET", "/v1/me/learning", undefined, session.token)).json()).toEqual({ organisations: [] });
    // The link worked once.
    const again = await inject("POST", "/v1/accounts/confirm", { token: linkIn(email).token, password: PASSWORD });
    expect(again.json().error).toBe("invalid_link");
    // Password sign-in goes to the account.
    expect((await inject("POST", "/v1/auth/login", { email, password: PASSWORD })).json().kind).toBe("account");
    // Signing up again with the same email sends a sign-in link instead (and says nothing more).
    expect((await inject("POST", "/v1/accounts", { name: "Someone", email })).statusCode).toBe(202);
    expect(linkIn(email).mail.text).toContain("/auth/magic#token=");
    const viaLink = await inject("POST", "/v1/auth/magic-link/verify", { token: linkIn(email).token });
    expect(viaLink.json().kind).toBe("account");
  });

  it("join organisations from the catalog with one account, and see their learning everywhere", async () => {
    const { session } = await student();
    const a = await signup(ctx.app);
    const b = await signup(ctx.app);
    await publishOrganisation(ctx.app, a);
    await publishOrganisation(ctx.app, b);

    const inA = await inject("POST", `/v1/public/orgs/${a.slug}/join`, {}, session.token);
    expect(inA.statusCode).toBe(201);
    // A learner session (ADR 0023): the platform account learns there through its learner record.
    expect(inA.json()).toMatchObject({ kind: "learner", user: { tenantId: a.user.tenantId, roles: ["student"] } });
    // Joining again enters the same membership.
    expect((await inject("POST", `/v1/public/orgs/${a.slug}/join`, {}, inA.json().token)).json().user.id).toBe(
      inA.json().user.id,
    );
    const inB = (await inject("POST", `/v1/public/orgs/${b.slug}/join`, {}, inA.json().token)).json() as AuthResponse;
    expect(inB.user.tenantId).toBe(b.user.tenantId);

    const learning = (await inject("GET", "/v1/me/learning", undefined, inB.token)).json()
      .organisations as MyLearningOrganisation[];
    expect(learning.map((o) => [o.slug, o.current]).sort()).toEqual(
      [
        [a.slug, false],
        [b.slug, true],
      ].sort(),
    );
    // Each organisation with what the person has there: courses, live sessions, mentoring, certificates.
    expect(learning.find((o) => o.slug === a.slug)).toMatchObject({
      courses: [],
      live: [],
      mentoring: [],
      certificates: 0,
    });
    // The organisations see a customer from the catalog.
    const people = (await inject("GET", "/v1/users", undefined, a.token)).json().users;
    expect(people.find((p: { id: string }) => p.id === inA.json().user.id)).toMatchObject({
      external: true,
      roles: ["student"],
    });
    // Back to the account itself.
    expect((await inject("POST", "/v1/auth/switch", {}, inB.token)).json().kind).toBe("account");
  });

  it("can't walk into an invitation sent to their email before they proved it", async () => {
    const school = await signup(ctx.app);
    await publishOrganisation(ctx.app, school);
    const email = `squat-${randomBytes(4).toString("hex")}@example.com`;
    await inject("POST", "/v1/users", { email, name: "Invited", roles: ["student"] }, school.token);
    // A platform account for that email whose mailbox was never proven (written directly here).
    await ctx.services.sql`select link_account(${email}, 'Squatter', null)`;
    await ctx.services
      .sql`update accounts set password_hash = ${await hashPassword(PASSWORD)}, email_verified_at = null where email = ${email} and tenant_id is null`;
    const session = (await inject("POST", "/v1/auth/login", { email, password: PASSWORD })).json() as AuthResponse;
    expect(session.kind).toBe("account");
    // The invitation belongs to the school's own account (ADR 0023): joining with this one is refused.
    const join = await inject("POST", `/v1/public/orgs/${school.slug}/join`, {}, session.token);
    expect(join.json().error).toBe("account_exists");
  });

  it("follows the platform setting for signups", async () => {
    // The admin console writes the platform's settings straight into platform_settings. Read here in a
    // transaction that is rolled back: switched off for real, every other test file signing someone up
    // at the same time was refused (learner-limits, run 10488).
    const rolledBack = new Error("rolled back");
    let seen: boolean | undefined;
    await ctx.services.sql
      .begin(async (tx) => {
        await tx`insert into platform_settings (key, value) values ('signupStudents', ${tx.json(false)})
          on conflict (key) do update set value = excluded.value, updated_at = now()`;
        seen = (await loadSettings(tx as never, true)).signupStudents;
        throw rolledBack;
      })
      .catch((e: unknown) => {
        if (e !== rolledBack) throw e;
      });
    expect(seen).toBe(false);
    // The routes with that setting, for this file only.
    signupOff.on = true;
    try {
      expect((await inject("GET", "/v1/auth/methods")).json().studentSignup).toBe(false);
      expect(
        (
          await inject("POST", "/v1/accounts", { name: "N", email: `n-${randomBytes(3).toString("hex")}@x.test` })
        ).json().error,
      ).toBe("signup_disabled");
    } finally {
      signupOff.on = false;
    }
  });
});
