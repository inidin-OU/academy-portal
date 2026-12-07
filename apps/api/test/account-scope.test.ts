import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse, Role } from "@academy/contracts";
import { bearer, createTestApp, publishOrganisation, signup, waitMs, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const hex = () => randomBytes(4).toString("hex");

/** An account: a platform account, or with `tenantId` that organisation's own (ADR 0023). */
async function account(email = `person-${hex()}@scope.test`, tenantId: string | null = null) {
  const [a] = await ctx.services.sql<
    { id: string }[]
  >`insert into accounts (email, name, tenant_id) values (${email}, 'Sam Scope', ${tenantId}) returning id`;
  return { id: a!.id, email };
}

/** A membership of the account in an organisation (a learner record from the catalog when `external`). */
async function member(a: { id: string; email: string }, tenantId: string, roles: Role[], external = false) {
  await ctx.services.sql`
    insert into users (tenant_id, email, name, roles, external, account_id, joined_at)
    values (${tenantId}, ${a.email}, 'Sam Scope', ${ctx.services.sql.array(roles)}, ${external}, ${a.id}, now())
  `;
}

describe("account scope (ADR 0023)", () => {
  it("keeps an organisation's account in that organisation", async () => {
    const one = await signup(ctx.app);
    const two = await signup(ctx.app);
    const a = await account(undefined, one.user.tenantId);
    await member(a, one.user.tenantId, ["trainer"]);
    // A second membership elsewhere is refused.
    await expect(member(a, two.user.tenantId, ["student"], true)).rejects.toMatchObject({ code: "AC002" });
    // So is moving an account that learns elsewhere into an organisation.
    const b = await account();
    await member(b, two.user.tenantId, ["student"], true);
    await expect(
      ctx.services.sql`update accounts set tenant_id = ${one.user.tenantId} where id = ${b.id}`,
    ).rejects.toMatchObject({ code: "AC002" });
  });

  it("lets a platform account only learn: no staff roles, nothing but learner records", async () => {
    const one = await signup(ctx.app);
    const a = await account();
    await expect(member(a, one.user.tenantId, ["trainer"], true)).rejects.toMatchObject({ code: "AC002" });
    await expect(member(a, one.user.tenantId, ["student"])).rejects.toMatchObject({ code: "AC002" });
    await member(a, one.user.tenantId, ["student", "mentee"], true);
  });

  it("allows the same email once on the platform and once per organisation", async () => {
    const one = await signup(ctx.app);
    const email = `twice-${hex()}@scope.test`;
    await account(email);
    await expect(account(email)).rejects.toMatchObject({ code: "23505" });
    await account(email, one.user.tenantId);
    await expect(account(email, one.user.tenantId)).rejects.toMatchObject({ code: "23505" });
    // The platform account is still the one found by email and linked to.
    const [linked] = await ctx.services.sql<{ id: string }[]>`select link_account(${email}, 'Sam', null) as id`;
    const [platform] = await ctx.services.sql<
      { id: string }[]
    >`select id from accounts where email = ${email} and tenant_id is null`;
    expect(linked!.id).toBe(platform!.id);
  });

  it("keeps a learner from the catalog off the organisation's staff", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const mailer = ctx.services.mailer as MemoryMailer;
    const email = `learner-${hex()}@scope.test`;
    await ctx.app.inject({ method: "POST", url: "/v1/accounts", payload: { name: "Lea Lernt", email } });
    // The link goes out after the answer; on a busy runner it can take a moment.
    await expect.poll(() => mailer.last(email), { timeout: waitMs(5000) }).toBeDefined();
    const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
    const session = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/accounts/confirm",
        payload: { token, password: "Learning pass phrase 7!" },
      })
    ).json() as AuthResponse;
    const learner = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/public/orgs/${owner.slug}/join`,
        headers: bearer(session.token),
      })
    ).json() as AuthResponse;
    const promote = await ctx.app.inject({
      method: "PATCH",
      url: `/v1/users/${learner.user.id}`,
      headers: bearer(owner.token),
      payload: { roles: ["trainer"] },
    });
    expect(promote.json().error).toBe("external_learner");
  });
});
