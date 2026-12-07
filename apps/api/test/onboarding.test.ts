import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, SensitiveNoticeState } from "@academy/contracts";
import type { Claims } from "../src/auth/plugin.js";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

describe("welcome wizard", () => {
  it("is open for new people until they finish or skip it, and can be opened again", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const get = () => ctx.app.inject({ method: "GET", url: "/v1/me/onboarding", headers: bearer(learner.token) });
    const put = (payload: object) =>
      ctx.app.inject({ method: "PUT", url: "/v1/me/onboarding", headers: bearer(learner.token), payload });

    expect((await get()).json()).toEqual({ done: false, goal: null });
    expect((await put({ done: false, goal: "ask-ai" })).json()).toEqual({ done: false, goal: "ask-ai" });
    expect((await put({ done: true })).json()).toEqual({ done: true, goal: "ask-ai" });
    expect((await get()).json()).toEqual({ done: true, goal: "ask-ai" });
    expect((await put({ done: true, goal: "no-such-goal" })).statusCode).toBe(400);

    expect((await put({ done: false })).json()).toEqual({ done: false, goal: "ask-ai" });
    // Someone else's state is untouched.
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me/onboarding", headers: bearer(owner.token) })).json().done,
    ).toBe(false);
  });
});

describe("the notice on sensitive information (ADR 0349)", () => {
  const notice = (token: string | null, method: "GET" | "POST" = "GET") =>
    ctx.app.inject({ method, url: "/v1/me/sensitive-notice", ...(token ? { headers: bearer(token) } : {}) });
  const claimsOf = (s: AuthResponse) => {
    const { exp: _exp, iat: _iat, ...claims } = ctx.app.jwt.decode<Claims & { exp?: number; iat?: number }>(s.token)!;
    return claims;
  };

  it("is open until the person confirms it, keeps the first time, and is kept with their account", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    expect((await notice(learner.token)).json()).toEqual({ confirmedAt: null });
    // Finishing or skipping the wizard doesn't confirm it.
    await ctx.app.inject({
      method: "PUT",
      url: "/v1/me/onboarding",
      headers: bearer(learner.token),
      payload: { done: true },
    });
    expect((await notice(learner.token)).json()).toEqual({ confirmedAt: null });

    const confirmed = await notice(learner.token, "POST");
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    const at = confirmed.json<SensitiveNoticeState>().confirmedAt!;
    expect(Date.parse(at)).toBeGreaterThan(Date.now() - 60_000);
    expect((await notice(learner.token)).json()).toEqual({ confirmedAt: at });
    expect((await notice(learner.token, "POST")).json()).toEqual({ confirmedAt: at });
    const [row] = await ctx.services.sql<
      { at: Date | null }[]
    >`select sensitive_notice_at as at from accounts where id = ${claimsOf(learner).acc!}`;
    expect(row?.at?.toISOString()).toBe(at);
    // Someone else's stays theirs.
    expect((await notice(owner.token)).json()).toEqual({ confirmedAt: null });
  });

  it("works without an organisation, counts once for a platform account at several organisations", async () => {
    const platform = await platformAccountSession(ctx);
    expect(platform.kind).toBe("account");
    expect((await notice(platform.token)).json()).toEqual({ confirmedAt: null });
    expect((await notice(platform.token, "POST")).json<SensitiveNoticeState>().confirmedAt).not.toBeNull();

    // A platform account learning at an organisation: the account holds it, not the membership.
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await catalogLearner(ctx, owner.slug);
    expect(learner.kind).toBe("learner");
    const at = (await notice(learner.token, "POST")).json<SensitiveNoticeState>().confirmedAt;
    expect(at).not.toBeNull();
    const [m] = await ctx.services.sql<
      { at: Date | null }[]
    >`select sensitive_notice_at as at from users where id = ${learner.user.id}`;
    expect(m?.at).toBeNull();
    const [a] = await ctx.services.sql<
      { at: Date | null }[]
    >`select sensitive_notice_at as at from accounts where id = ${claimsOf(learner).acc!}`;
    expect(a?.at?.toISOString()).toBe(at);
  });

  it("keeps it on the membership of someone an LMS created without an account", async () => {
    const owner = await signup(ctx.app);
    const [lms] = await ctx.services.sql<{ id: string }[]>`
      insert into users (tenant_id, email, name, roles) values (${owner.user.tenantId}, ${`lti-${randomBytes(4).toString("hex")}@lti.invalid`}, 'LMS', '{student}') returning id
    `;
    const { acc: _acc, ...base } = claimsOf(owner);
    const token = ctx.app.jwt.sign(
      { ...base, sub: lms!.id, roles: ["student"], name: "LMS", email: "lms@lti.invalid" },
      { expiresIn: "5m" },
    );
    expect((await notice(token)).json()).toEqual({ confirmedAt: null });
    const at = (await notice(token, "POST")).json<SensitiveNoticeState>().confirmedAt;
    expect(at).not.toBeNull();
    const [row] = await ctx.services.sql<
      { at: Date | null }[]
    >`select sensitive_notice_at as at from users where id = ${lms!.id}`;
    expect(row?.at?.toISOString()).toBe(at);
  });

  it("is confirmed only by the person, signed in themselves", async () => {
    const owner = await signup(ctx.app);
    expect((await notice(null)).statusCode).toBe(401);
    expect((await notice(null, "POST")).statusCode).toBe(401);
    // An agent with an access token (minted in-process as the MCP server does) reads it but never confirms it.
    const agent = ctx.app.jwt.sign({ ...claimsOf(owner), via: "access_token" }, { expiresIn: "5m" });
    const refused = await notice(agent, "POST");
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("notice_needs_person");
    expect((await notice(owner.token)).json()).toEqual({ confirmedAt: null });
  });
});
