import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, publishOrganisation, signup, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const PASSWORD = "Leaving for good 4!";

/** A student with their own account (and password) on the platform. */
async function student() {
  const email = `leaver-${randomBytes(4).toString("hex")}@example.com`;
  await call("POST", "/v1/accounts", undefined, { name: "Lea Ver", email });
  const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
  const session = (
    await call("POST", "/v1/accounts/confirm", undefined, { token, password: PASSWORD })
  ).json() as AuthResponse;
  return { email, session };
}

describe("deleting one's own account", () => {
  it("erases every learner record and the account", async () => {
    const { email, session } = await student();
    const a = await signup(ctx.app);
    const b = await signup(ctx.app);
    await publishOrganisation(ctx.app, a);
    await publishOrganisation(ctx.app, b);
    const inA = (await call("POST", `/v1/public/orgs/${a.slug}/join`, session.token)).json() as AuthResponse;
    await call("POST", `/v1/public/orgs/${b.slug}/join`, inA.token);

    expect((await call("GET", "/v1/me/account", inA.token)).json().deletion).toEqual({ allowed: true });
    expect(
      (await call("DELETE", "/v1/me/account", inA.token, { confirm: "delete", password: "Wrong pass 1!" })).json()
        .error,
    ).toBe("wrong_password");
    expect((await call("DELETE", "/v1/me/account", inA.token, { confirm: "yes", password: PASSWORD })).statusCode).toBe(
      400,
    );
    const asked = await call("DELETE", "/v1/me/account", inA.token, { confirm: "delete", password: PASSWORD });
    expect(asked.statusCode, asked.body).toBe(202);
    expect(Date.parse(asked.json().deletesAt) - Date.now()).toBeGreaterThan(47 * 60 * 60_000);
    // Deactivated at once: the session ends, no sign-in, the email has the link to take it back.
    expect((await call("GET", "/v1/me/account", inA.token)).statusCode).toBe(401);
    expect((await call("POST", "/v1/auth/login", undefined, { email, password: PASSWORD })).json().error).toBe(
      "account_deletion_pending",
    );
    expect(mailer.last(email)!.text).toContain("/auth/keep-account#token=");
    expect(await ctx.services.sql`select 1 from accounts where email = ${email}`).toHaveLength(1);
    // Not before the 48 hours are over; then for good.
    expect(await ctx.app.finishAccountDeletions()).toBe(0);
    expect(await ctx.app.finishAccountDeletions(new Date(Date.now() + 49 * 60 * 60_000))).toBeGreaterThanOrEqual(1);

    const [erased] = await ctx.services.sql<
      { name: string; erasedAt: Date | null; accountId: string | null }[]
    >`select name, erased_at, account_id from users where id = ${inA.user.id}`;
    expect(erased).toMatchObject({ name: "Deleted user", accountId: null });
    expect(erased!.erasedAt).not.toBeNull();
    // Both memberships went: nobody in either organisation has the address any more.
    expect((await ctx.services.sql`select 1 from users where email = ${email}`).length).toBe(0);
    expect((await ctx.services.sql`select 1 from accounts where email = ${email}`).length).toBe(0);
    expect((await call("POST", "/v1/auth/login", undefined, { email, password: PASSWORD })).statusCode).toBe(401);
    expect((await call("GET", "/v1/me/account", inA.token)).statusCode).toBe(401);
    expect(mailer.last(email)!.subject).toContain("was deleted");
  }, 60_000);

  it("works without a password right after signing in", async () => {
    const email = `fresh-${randomBytes(4).toString("hex")}@example.com`;
    await ctx.services.sql`insert into accounts (email, name, email_verified_at) values (${email}, 'Sam Fresh', now())`;
    await call("POST", "/v1/auth/magic-link", undefined, { email });
    const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
    const session = (await call("POST", "/v1/auth/magic-link/verify", undefined, { token })).json() as AuthResponse;
    expect((await call("DELETE", "/v1/me/account", session.token, { confirm: "delete" })).statusCode).toBe(202);
  });

  it("takes the deletion back with the email's link within 48 hours, once", async () => {
    const { email, session } = await student();
    expect(
      (await call("DELETE", "/v1/me/account", session.token, { confirm: "delete", password: PASSWORD })).statusCode,
    ).toBe(202);
    const link = decodeURIComponent(/keep-account#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
    expect(
      (await call("POST", "/v1/accounts/deletion/cancel", undefined, { token: "x".repeat(43) })).json().error,
    ).toBe("invalid_link");
    expect((await call("POST", "/v1/accounts/deletion/cancel", undefined, { token: link })).statusCode).toBe(200);
    expect((await call("POST", "/v1/accounts/deletion/cancel", undefined, { token: link })).json().error).toBe(
      "invalid_link",
    );
    // The account stays and signs in again; the sweep leaves it alone.
    expect((await call("POST", "/v1/auth/login", undefined, { email, password: PASSWORD })).statusCode).toBe(200);
    await ctx.app.finishAccountDeletions(new Date(Date.now() + 49 * 60 * 60_000));
    expect(await ctx.services.sql`select 1 from accounts where email = ${email}`).toHaveLength(1);
  });

  it("can't take it back once the 48 hours are over", async () => {
    const { email, session } = await student();
    expect(
      (await call("DELETE", "/v1/me/account", session.token, { confirm: "delete", password: PASSWORD })).statusCode,
    ).toBe(202);
    const link = decodeURIComponent(/keep-account#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
    await ctx.services
      .sql`update accounts set deletion_requested_at = now() - interval '49 hours' where email = ${email}`;
    expect((await call("POST", "/v1/accounts/deletion/cancel", undefined, { token: link })).json().error).toBe(
      "invalid_link",
    );
    await ctx.app.finishAccountDeletions();
    expect(await ctx.services.sql`select 1 from accounts where email = ${email}`).toHaveLength(0);
  });

  it("is refused for organisations' own accounts and the last administrator", async () => {
    const owner = await signup(ctx.app);
    // An organisation's own account (ADR 0023) is the organisation's to delete.
    const sam = await addUser(ctx.app, owner, "student");
    expect((await call("GET", "/v1/me/account", sam.token)).json().deletion).toEqual({
      allowed: false,
      reason: "company_account",
    });
    expect((await call("DELETE", "/v1/me/account", sam.token, { confirm: "delete" })).json().error).toBe(
      "company_account",
    );
    expect((await call("DELETE", "/v1/me/account", owner.token, { confirm: "delete" })).json().error).toBe(
      "company_account",
    );

    // An account connected to a company sign-in is the organisation's to delete.
    const worker = await addUser(ctx.app, owner, "student");
    const c = (
      await call("POST", "/v1/admin/sso/connections", owner.token, {
        provider: "microsoft",
        name: "Entra",
        directoryId: randomUUID(),
        clientId: "c",
        clientSecret: "secret-1234",
      })
    ).json().connection;
    await ctx.services.sql`
      insert into user_identities (account_id, provider, connection_id, subject, email)
      select account_id, 'sso', ${c.id}, ${randomUUID()}, email from users where id = ${worker.user.id}
    `;
    expect((await call("GET", "/v1/me/account", worker.token)).json().deletion).toEqual({
      allowed: false,
      reason: "company_account",
    });
    expect((await call("DELETE", "/v1/me/account", worker.token, { confirm: "delete" })).json().error).toBe(
      "company_account",
    );
  });
});
