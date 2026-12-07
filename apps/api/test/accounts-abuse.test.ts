import { createPublicAiTestApp } from "./public-fixtures.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { admitPlatformAi, aiDailyLimit, forgetAiDailyLimit } from "../src/auth/premium.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  platformAccountSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
  signupWith as signupAndConfirm,
} from "./helpers.js";

/** Accounts and abuse. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicAiTestApp({ webUrl: "https://academy.example.com" });
});
afterAll(() => ctx.close());

const call = (
  app: TestContext["app"],
  method: "GET" | "POST" | "PUT" | "PATCH",
  url: string,
  token?: string,
  payload?: object,
  remoteAddress?: string,
) =>
  app.inject({
    method,
    url,
    ...(token ? { headers: bearer(token) } : {}),
    ...(payload ? { payload } : {}),
    ...(remoteAddress ? { remoteAddress } : {}),
  });

describe("public registrations", () => {
  it("has no public form that makes an account and books in one step (ADR 0282)", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const { course } = await draftCourse(ctx.app, owner.token, "Open course");
    await call(ctx.app, "POST", `/v1/courses/${course.id}/publish`, owner.token);
    expect(
      (
        await call(ctx.app, "PATCH", `/v1/courses/${course.id}/settings`, owner.token, {
          listedPublicly: true,
          access: "restricted",
        })
      ).statusCode,
    ).toBe(200);

    // Nobody can choose a password for someone else's address any more: accounts are made at the way in.
    const body = {
      name: "Victim",
      email: `victim-${randomBytes(3).toString("hex")}@example.com`,
      password: "Squatter pass phrase 7!",
    };
    expect(
      (
        await call(
          ctx.app,
          "POST",
          `/v1/public/orgs/${owner.slug}/courses/${course.id}/register`,
          undefined,
          body,
          "198.51.100.20",
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call(
          ctx.app,
          "POST",
          `/v1/public/orgs/${owner.slug}/events/00000000-0000-4000-8000-000000000000/register`,
          undefined,
          body,
          "198.51.100.20",
        )
      ).statusCode,
    ).toBe(404);
  });
});

describe("start passwords", () => {
  it("sets a start password only for someone who never signed in", async () => {
    const owner = await signup(ctx.app);
    const fresh = (
      await call(ctx.app, "POST", "/v1/users", owner.token, {
        email: `new-${randomBytes(3).toString("hex")}@${owner.slug}.test`,
        name: "New Person",
        roles: ["student"],
      })
    ).json().user;
    expect(
      (await call(ctx.app, "PUT", `/v1/users/${fresh.id}/password`, owner.token, { password: "Start pass phrase 7!" }))
        .statusCode,
    ).toBe(200);

    // Someone who has signed in has their own things behind the account: a reset link by mail instead.
    const member = await addUser(ctx.app, owner, "student");
    const res = await call(ctx.app, "PUT", `/v1/users/${member.user.id}/password`, owner.token, {
      password: "Start pass phrase 7!",
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("person_signed_in");
    expect((await call(ctx.app, "POST", `/v1/users/${member.user.id}/password-reset`, owner.token)).json()).toEqual({
      sent: true,
    });
  });
});

describe("organisation signup and invitations", () => {
  let strict: TestContext;
  beforeAll(async () => {
    strict = await createTestApp({
      signupLimits: { orgsPerIpHourly: 2, orgsPerEmailDaily: 1, registrationsPerEmailHourly: 1_000_000 },
      invites: { newOrgDays: 14, newOrgDaily: 3, newOrgsHourly: 1_000_000 },
    });
  });
  afterAll(() => strict.close());

  const found = (slug: string, email: string, ip: string) =>
    signupAndConfirm(
      strict.app,
      { tenantName: `Org ${slug}`, tenantSlug: slug, ownerName: "Owner", ownerEmail: email },
      { remoteAddress: ip },
    );

  it("lets only a few organisations be created per network and per owner address", async () => {
    const ip = "198.51.100.30";
    expect((await found(uniqueSlug(), `a-${randomBytes(3).toString("hex")}@example.com`, ip)).statusCode).toBe(201);
    expect((await found(uniqueSlug(), `b-${randomBytes(3).toString("hex")}@example.com`, ip)).statusCode).toBe(201);
    expect((await found(uniqueSlug(), `c-${randomBytes(3).toString("hex")}@example.com`, ip)).json().error).toBe(
      "too_many_attempts",
    );

    const email = `same-${randomBytes(3).toString("hex")}@example.com`;
    expect((await found(uniqueSlug(), email, "198.51.100.31")).statusCode).toBe(201);
    expect((await found(uniqueSlug(), email, "198.51.100.32")).json().error).toBe("too_many_attempts");
  });

  it("gives a new organisation a few invitations a day, all of a list or none, until it is older", async () => {
    const slug = uniqueSlug();
    const owner = { ...((await found(slug, `owner@${slug}.test`, "198.51.100.40")).json() as AuthResponse), slug };
    const invite = (n: string) =>
      call(strict.app, "POST", "/v1/users", owner.token, { email: `${n}@${slug}.test`, name: n, roles: ["student"] });
    for (const n of ["one", "two"]) expect((await invite(n)).statusCode).toBe(201);

    // Two more in one list: only one is left today, so none of them is invited.
    const list = await call(strict.app, "POST", "/v1/users/bulk-invite", owner.token, {
      rows: [
        { name: "Three", email: `three@${slug}.test`, role: "student" },
        { name: "Four", email: `four@${slug}.test`, role: "student" },
      ],
      dryRun: false,
    });
    expect(list.statusCode).toBe(429);
    expect(list.json()).toMatchObject({ error: "invite_quota", remaining: 1 });
    const people = (await call(strict.app, "GET", "/v1/users", owner.token)).json().users as { email: string }[];
    expect(people.map((p) => p.email)).not.toContain(`three@${slug}.test`);

    expect((await invite("three")).statusCode).toBe(201);
    const over = await invite("four");
    expect(over.statusCode).toBe(429);
    expect(over.json()).toMatchObject({ error: "invite_quota", remaining: 0 });

    // Past its first days the organisation invites as many as it needs.
    await strict.services.sql`update tenants set created_at = now() - interval '15 days' where slug = ${slug}`;
    expect((await invite("four")).statusCode).toBe(201);
  });
});

describe("the platform's AI", () => {
  it("gives a platform account nobody confirmed a tenth of the daily requests", async () => {
    const [account] = await ctx.services.sql<{ id: string }[]>`
      insert into accounts (email, name) values (${`unproven-${randomBytes(3).toString("hex")}@example.com`}, 'Unproven') returning id
    `;
    forgetAiDailyLimit();
    const share = Math.max(1, Math.floor((await aiDailyLimit(ctx.services.sql)) * 0.1));
    for (let i = 0; i < share; i++) await admitPlatformAi(ctx.services.sql, ctx.services.redis, account!.id);
    await expect(admitPlatformAi(ctx.services.sql, ctx.services.redis, account!.id)).rejects.toMatchObject({
      code: "premium_limit",
    });

    // Once the mailbox is proven, the full number.
    await ctx.services.sql`update accounts set email_verified_at = now() where id = ${account!.id}`;
    await expect(admitPlatformAi(ctx.services.sql, ctx.services.redis, account!.id)).resolves.toBeUndefined();
  });

  it("stops the platform's AI for its learners once the day's budget is spent, counting unpriced calls by tokens", async () => {
    const owner = await signup(ctx.app);
    const [account] = await ctx.services.sql<{ id: string }[]>`
      insert into accounts (email, name, email_verified_at) values (${`budget-${randomBytes(3).toString("hex")}@example.com`}, 'Budget', now()) returning id
    `;
    // In a transaction rolled back at the end: the budget and today's spending are the whole platform's.
    const rollback = new Error("rollback");
    await ctx.services.sql
      .begin(async (tx) => {
        await tx`update premium_settings set ai_daily_budget_eur = 1`;
        // Synthetic fallback token cost, scoped to this rolled-back transaction.
        await tx`update pricing_costs set costs = jsonb_set(costs, '{aiOutputPerMillion}', '2'::jsonb)`;
        forgetAiDailyLimit();
        await expect(admitPlatformAi(tx, ctx.services.redis, account!.id)).resolves.toBeUndefined();
        // No stored price: 3 million output tokens at the assumed 2 € per million cost 6 €.
        await tx`insert into ai_usage (tenant_id, feature, provider, model, output_tokens) values (${owner.user.tenantId}, 'mentor', 'platform:test', 'unpriced', 3000000)`;
        forgetAiDailyLimit();
        await expect(admitPlatformAi(tx, ctx.services.redis, account!.id)).rejects.toMatchObject({
          code: "platform_ai_budget",
        });
        throw rollback;
      })
      .catch((err: unknown) => {
        if (err !== rollback) throw err;
      });
    forgetAiDailyLimit();
  });

  it("keeps the platform's AI budget off the public price list and saves it under Pricing", async () => {
    const pub = (await call(ctx.app, "GET", "/v1/pricing", (await platformAccountSession(ctx)).token)).json();
    expect(pub.learner.aiDailyRequests).toBeGreaterThan(0);
    expect(pub.learner).not.toHaveProperty("aiDailyBudgetEur");
  });
});
