import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const accountOf = async (userId: string) =>
  (await ctx.services.sql<{ accountId: string | null }[]>`select account_id from users where id = ${userId}`)[0]!
    .accountId;

describe("accounts", () => {
  it("give each organisation its own account, also for the same email (ADR 0023)", async () => {
    const a = await signup(ctx.app);
    const b = await signup(ctx.app);
    const email = `both-${randomBytes(3).toString("hex")}@example.com`;
    const invite = (owner: typeof a) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/users",
        headers: bearer(owner.token),
        payload: { email, name: "Bo Both", roles: ["student"] },
      });
    const inA = (await invite(a)).json().user;
    const inB = (await invite(b)).json().user;
    const account = await accountOf(inA.id);
    expect(account).toBeTruthy();
    expect(await accountOf(inB.id)).not.toBe(account);
    const scopes = await ctx.services.sql<
      { tenantId: string | null }[]
    >`select tenant_id from accounts where email = ${email} order by tenant_id`;
    expect(scopes.map((r) => r.tenantId).sort()).toEqual([a.user.tenantId, b.user.tenantId].sort());
    // Inviting again in the same organisation finds that organisation's account.
    expect((await invite(a)).json().error).toBe("user_exists");
  });

  it("links memberships created before accounts, and leaves LMS-created people without one", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set account_id = null where id = ${learner.user.id}`;
    const [lms] = await ctx.services.sql<{ id: string }[]>`
      insert into users (tenant_id, email, name, roles) values (${owner.user.tenantId}, ${`lti-${randomBytes(4).toString("hex")}@lti.invalid`}, 'LMS', '{student}') returning id
    `;
    await ctx.services.sql`select link_unlinked_accounts()`;
    expect(await accountOf(learner.user.id)).toBeTruthy();
    expect(await accountOf(lms!.id)).toBeNull();
  });

  it("unlinks an erased membership from the account", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    expect(await accountOf(learner.user.id)).toBeTruthy();
    const erased = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/admin/users/${learner.user.id}`,
      headers: bearer(owner.token),
    });
    expect(erased.statusCode).toBe(200);
    expect(await accountOf(learner.user.id)).toBeNull();
  });
});
