import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compactVerify, decodeProtectedHeader, importJWK, type JWK } from "jose";
import { addUser, bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";

/** Signed policy profiles and tool facts for the learning app (ADR 0384). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

async function open(jws: string) {
  const keys = (await ctx.app.inject({ method: "GET", url: "/v1/companion/models/catalog-keys" })).json() as {
    keys: (JWK & { kid: string })[];
  };
  const header = decodeProtectedHeader(jws);
  const { payload } = await compactVerify(
    jws,
    await importJWK(
      keys.keys.find((k) => k.kid === header.kid)!,
      "ES256",
    ),
  );
  return { header, payload: JSON.parse(new TextDecoder().decode(payload)) as Record<string, unknown> };
}

describe("policy profiles", () => {
  it("answers none while nothing is published, then the audience's signed profile", async () => {
    await ctx.services.sql`delete from companion_policy_profiles`;
    const learner = await platformAccountSession(ctx);
    const none = await ctx.app.inject({
      method: "GET",
      url: "/v1/companion/policy-profile",
      headers: bearer(learner.token),
    });
    expect(none.statusCode, none.body).toBe(200);
    expect(none.json()).toEqual({ audience: "adult", profile: null });

    await ctx.services.sql`
      insert into companion_policy_profiles (audience, profile_id, version, document, legal_basis_ref, valid_from, published_at)
      -- fixed clock: valid from today by the database's clock, which the code checks with the same clock
      values ('adult', 'eu-adult-test', 3, ${ctx.services.sql.json({ features: { speechInput: "enabled" } })}, 'Test review 1', current_date, now()),
             ('org-adult', 'eu-org-adult-test', 1, ${ctx.services.sql.json({ features: {} })}, 'Test review 2', current_date, null)
    `;
    const res = (
      await ctx.app.inject({ method: "GET", url: "/v1/companion/policy-profile", headers: bearer(learner.token) })
    ).json() as { audience: string; profile: string };
    const { header, payload } = await open(res.profile);
    expect(header.typ).toBe("policy-profile+jws");
    expect(payload).toMatchObject({
      profileId: "eu-adult-test",
      version: 3,
      audience: "adult",
      legalBasisRef: "Test review 1",
      origin: ctx.config.cell.apiUrl,
      features: { speechInput: "enabled" },
    });
    expect(JSON.stringify(payload)).not.toContain(learner.user.email);

    // An organisation's adult member: that audience, whose profile is not published yet.
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    expect(
      (
        await ctx.app.inject({ method: "GET", url: "/v1/companion/policy-profile", headers: bearer(student.token) })
      ).json(),
    ).toEqual({ audience: "org-adult", profile: null });
    await ctx.services.sql`delete from companion_policy_profiles`;
  });
});

describe("tool facts", () => {
  it("lists every tool's scope, method, money and reading, signed", async () => {
    const learner = await platformAccountSession(ctx);
    const res = (
      await ctx.app.inject({ method: "GET", url: "/v1/companion/tool-facts", headers: bearer(learner.token) })
    ).json() as { facts: string };
    const { header, payload } = await open(res.facts);
    expect(header.typ).toBe("tool-facts+jws");
    const tools = payload.tools as {
      tool: string;
      scope: string;
      method: string;
      costsMoney: boolean;
      readsOnly: boolean;
    }[];
    expect(tools.length).toBeGreaterThan(50);
    expect(tools.find((t) => t.tool === "my_courses")).toMatchObject({
      scope: "learn:read",
      readsOnly: true,
      costsMoney: false,
    });
    expect(tools.some((t) => t.costsMoney && t.scope === "purchase")).toBe(true);
    expect(typeof payload.version).toBe("string");
  });

  it("needs signing in", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/v1/companion/tool-facts" })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/companion/policy-profile" })).statusCode).toBe(401);
  });
});
