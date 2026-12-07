import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, bearer, createTestApp, signup, signupToken, uniqueSlug, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("identity", () => {
  it("signs up a tenant with an owner and returns a usable token", async () => {
    const owner = await signup(ctx.app);
    expect(owner.user.roles).toEqual(["global_admin", "trainer"]);
    const me = await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ user: { id: owner.user.id }, tenant: { slug: owner.slug } });
  });

  it("makes the organisation only once the owner opens the link of the sign-up email (ADR 0422)", async () => {
    const slug = uniqueSlug("confirm");
    const email = `owner@${slug}.test`;
    const asked = await ctx.app.inject({
      method: "POST",
      url: "/v1/tenants",
      payload: {
        tenantName: `Org ${slug}`,
        tenantSlug: slug,
        ownerName: "Owner",
        ownerEmail: email,
        acceptTerms: true,
      },
    });
    expect(asked.statusCode).toBe(202);
    expect(asked.json()).toMatchObject({ pending: true });
    // Only development hands the token back (seeds and scripts); production mails it alone.
    expect(ctx.config.authMode === "dev" ? typeof asked.json().devConfirmToken : "string").toBe("string");
    // Nothing exists yet: no organisation, no account, no session.
    expect(await ctx.services.sql`select 1 from tenants where slug = ${slug}`).toHaveLength(0);
    expect(await ctx.services.sql`select 1 from accounts where email = ${email}`).toHaveLength(0);
    const [held] = await ctx.services.sql<
      { request: Record<string, unknown> }[]
    >`select request from organisation_signups where email = ${email}`;
    expect(held!.request).toMatchObject({ tenantSlug: slug, acceptTerms: true });
    // A made-up link changes nothing.
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/tenants/confirm",
          payload: { token: `${ctx.config.cell.id}.${"x".repeat(43)}` },
        })
      ).json().error,
    ).toBe("invalid_link");

    const token = signupToken(ctx.app, email);
    const made = await ctx.app.inject({ method: "POST", url: "/v1/tenants/confirm", payload: { token } });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json().user).toMatchObject({ email, roles: ["global_admin", "trainer"] });
    const [verified] = await ctx.services.sql<
      { at: Date | null }[]
    >`select email_verified_at as at from accounts where email = ${email}`;
    expect(verified!.at).not.toBeNull();
    // The link works once.
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/tenants/confirm", payload: { token } })).json().error,
    ).toBe("invalid_link");
    expect(await ctx.services.sql`select 1 from organisation_signups where email = ${email}`).toHaveLength(0);
  });

  it("drops a sign-up whose link expired", async () => {
    const slug = uniqueSlug("late");
    const email = `owner@${slug}.test`;
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/tenants",
          payload: { tenantName: `Org ${slug}`, tenantSlug: slug, ownerName: "Owner", ownerEmail: email },
        })
      ).statusCode,
    ).toBe(202);
    await ctx.services
      .sql`update organisation_signups set expires_at = now() - interval '1 minute' where email = ${email}`;
    const late = await ctx.app.inject({
      method: "POST",
      url: "/v1/tenants/confirm",
      payload: { token: signupToken(ctx.app, email) },
    });
    expect(late.json().error).toBe("invalid_link");
    expect(await ctx.services.sql`select 1 from organisation_signups where email = ${email}`).toHaveLength(0);
    expect(await ctx.services.sql`select 1 from tenants where slug = ${slug}`).toHaveLength(0);
  });

  it("rejects a duplicate tenant slug", async () => {
    const slug = uniqueSlug();
    await signup(ctx.app, slug);
    await expect(signup(ctx.app, slug)).rejects.toThrow(/409/);
  });

  it("validates signup input", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/tenants",
      payload: { tenantName: "X", tenantSlug: "Bad Slug!", ownerName: "", ownerEmail: "nope" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validation_failed");
  });

  it("logs in by tenant slug and email in dev mode, case-insensitively", async () => {
    const owner = await signup(ctx.app);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: owner.slug, email: owner.user.email.toUpperCase() },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.id).toBe(owner.user.id);
  });

  it("does not reveal whether the tenant or the user is unknown", async () => {
    const owner = await signup(ctx.app);
    const unknownUser = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: owner.slug, email: "ghost@example.com" },
    });
    const unknownTenant = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: uniqueSlug("none"), email: owner.user.email },
    });
    expect(unknownUser.statusCode).toBe(401);
    expect(unknownTenant.statusCode).toBe(401);
    expect(unknownUser.json()).toEqual(unknownTenant.json());
  });

  it("requires a valid token", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer("garbage") })).statusCode).toBe(401);
  });

  it("lets admins invite users and forbids learners from doing so", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    expect(learner.user.roles).toEqual(["student"]);

    const denied = await ctx.app.inject({
      method: "POST",
      url: "/v1/users",
      headers: bearer(learner.token),
      payload: { email: "x@example.com", name: "X", roles: ["org_admin"] },
    });
    expect(denied.statusCode).toBe(403);

    const dup = await ctx.app.inject({
      method: "POST",
      url: "/v1/users",
      headers: bearer(owner.token),
      payload: { email: learner.user.email, name: "Again", roles: ["student"] },
    });
    expect(dup.statusCode).toBe(409);

    const list = await ctx.app.inject({ method: "GET", url: "/v1/users", headers: bearer(owner.token) });
    expect(list.json().users).toHaveLength(2);
  });

  it("cannot invite another owner", async () => {
    const owner = await signup(ctx.app);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/users",
      headers: bearer(owner.token),
      payload: { email: "o2@example.com", name: "O2", role: "owner" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("allows the web app's cross-origin methods in CORS preflight", async () => {
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const res = await ctx.app.inject({
        method: "OPTIONS",
        url: "/v1/learning-objects/00000000-0000-4000-8000-000000000000/progress",
        headers: {
          origin: "http://localhost:3000",
          "access-control-request-method": method,
          "access-control-request-headers": "authorization,content-type",
        },
      });
      expect(res.statusCode).toBe(204);
      expect(String(res.headers["access-control-allow-methods"]).split(/,\s*/)).toContain(method);
    }
  });
});
