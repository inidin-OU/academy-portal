import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthResponse, OrganisationContractsView } from "@academy/contracts";

// The test database holds other tests' organisations; a fresh single instance has none.
// The mode lives here too, not in the shared platform_operator: the other test files, which run at the
// same time against the same database, would read "single" meanwhile and refuse their sign-ups.
const fresh = vi.hoisted(() => ({ instance: false, mode: "saas" as "saas" | "single" }));
vi.mock("../src/operator/operator.js", async (original) => {
  const m = await original<typeof import("../src/operator/operator.js")>();
  return {
    ...m,
    operatorSettings: async (sql: Parameters<typeof m.operatorSettings>[0]) => ({
      ...(await m.operatorSettings(sql)),
      operationMode: fresh.mode,
    }),
  };
});
vi.mock("../src/modules/identity/organisations.js", async (original) => {
  const m = await original<typeof import("../src/modules/identity/organisations.js")>();
  return {
    ...m,
    organisationCount: async (sql: Parameters<typeof m.organisationCount>[0]) =>
      fresh.instance ? 0 : m.organisationCount(sql),
  };
});
import type { MemoryMailer } from "../src/mail/mailer.js";
import { marketplaceSettings } from "../src/payments/marketplace.js";
import { termsAccepted } from "../src/modules/organisation/contracts.js";
import { bearer, createTestApp, platformJobRunner, signup, uniqueSlug, type TestContext } from "./helpers.js";

/**
 * A single instance (ADR 0269): the operator and its one organisation are the same company. No
 * contracts, no further organisations by sign-up (the console creates the one), no marketplace
 * between organisations, no free learners. The organisation itself keeps everything.
 */

let ctx: TestContext;
const call = (method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const mailer = () => ctx.services.mailer as MemoryMailer;
const hex = () => randomBytes(4).toString("hex");
const PASSWORD = "Learning for good 4!";

function mode(m: "saas" | "single") {
  fresh.mode = m;
}

/** As the console does it: a row; the worker does the rest. */
async function job(kind: string, payload: object) {
  const [j] = await ctx.services.sql<{ id: string }[]>`
    insert into platform_jobs (kind, payload, requested_by) values (${kind}, ${ctx.services.sql.json(payload as never)}, 'ops@operator.test') returning id`;
  const runner = platformJobRunner(ctx);
  while (await runner.processNext());
  return (
    await ctx.services.sql<
      { status: string; result: Record<string, unknown> | null; error: string | null }[]
    >`select status, result, error from platform_jobs where id = ${j!.id}`
  )[0]!;
}

let owner: AuthResponse & { slug: string };
let learner: AuthResponse;

beforeAll(async () => {
  ctx = await createTestApp();
  // Made while the platform still ran as a service: an organisation and a free learner.
  owner = await signup(ctx.app);
  const email = `learner-${hex()}@example.com`;
  await call("POST", "/v1/accounts", undefined, { name: "Lea Lernt", email });
  const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer().last(email)!.text)![1]!);
  learner = (
    await call("POST", "/v1/accounts/confirm", undefined, { token, password: PASSWORD })
  ).json() as AuthResponse;
}, 60_000);
afterAll(async () => {
  await mode("saas");
  await ctx.close();
});

describe("a single instance (ADR 0269)", () => {
  it("makes no organisation from the console where organisations sign up themselves", async () => {
    const slug = uniqueSlug();
    expect(
      await job("organisation_create", {
        name: "Kunde",
        slug,
        ownerName: "Kai Kunde",
        ownerEmail: `kai-${hex()}@saas.test`,
      }),
    ).toMatchObject({ status: "failed", error: "organisations_sign_up_themselves" });
    expect(await ctx.services.sql`select 1 from tenants where slug = ${slug}`).toHaveLength(0);
  });

  it("lets the console create a single instance's organisation by a platform job, whose owner is invited", async () => {
    await mode("single");
    fresh.instance = true;
    try {
      const slug = uniqueSlug();
      const ownerEmail = `boss-${hex()}@single.test`;
      const done = await job("organisation_create", {
        name: "Eigene Akademie",
        slug,
        ownerName: "Bea Boss",
        ownerEmail,
        locale: "de",
      });
      expect(done).toMatchObject({ status: "done", result: { slug, invited: true } });
      const [t] = await ctx.services.sql<{ name: string }[]>`select name from tenants where slug = ${slug}`;
      expect(t!.name).toBe("Eigene Akademie");
      expect(mailer().last(ownerEmail)?.text).toMatch(/\/auth\/invite/);
      // The same slug again: refused, nothing made.
      expect(
        await job("organisation_create", { name: "Again", slug, ownerName: "X", ownerEmail: `x-${hex()}@single.test` }),
      ).toMatchObject({ status: "failed", error: "slug_taken" });
    } finally {
      fresh.instance = false;
      await mode("saas");
    }
  });

  it("switches off what a company running the platform for itself has no use for", async () => {
    await mode("single");

    // Nobody signs up: no organisations, no free learners; the console's job refuses a second organisation.
    const methods = (await call("GET", "/v1/auth/methods")).json() as { signup: boolean; studentSignup: boolean };
    expect(methods).toMatchObject({ signup: false, studentSignup: false });
    const slug = uniqueSlug();
    expect(
      (
        await call("POST", "/v1/tenants", undefined, {
          tenantName: "Second",
          tenantSlug: slug,
          ownerName: "O",
          ownerEmail: `o-${hex()}@single.test`,
          acceptTerms: false,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await call("POST", "/v1/accounts", undefined, { name: "Fred Frei", email: `fred-${hex()}@example.com` }))
        .statusCode,
    ).toBe(403);
    expect(
      await job("organisation_create", { name: "Second", slug, ownerName: "O", ownerEmail: `o-${hex()}@single.test` }),
    ).toMatchObject({ status: "failed", error: "single_instance_organisation_exists" });

    // No contracts: nothing to read or accept, nothing that waits for them.
    const contracts = (
      await call("GET", "/v1/admin/organisation/contracts", owner.token)
    ).json() as OrganisationContractsView;
    expect(contracts).toMatchObject({ inUse: false, contracts: [] });
    expect(
      (
        await call("POST", "/v1/admin/organisation/contracts/terms/accept", owner.token, {
          version: "2026-11-1",
          business: true,
        })
      ).json().error,
    ).toBe("contracts_not_used");
    expect((await call("GET", "/v1/public/contracts/dpa")).statusCode).toBe(404);
    expect(await termsAccepted(ctx.services.sql, owner.user.tenantId)).toBe(true);

    // No marketplace between organisations: every organisation sells on its own account.
    await ctx.services.sql`update platform_marketplace set enabled = true`;
    expect((await marketplaceSettings(ctx.services.sql)).enabled).toBe(false);
    await ctx.services.sql`update platform_marketplace set enabled = false`;

    // No Premium or Pro for free learners.
    expect((await call("GET", "/v1/premium", learner.token)).json()).toMatchObject({ eligible: false });
    expect(
      (await call("POST", "/v1/premium/checkout", learner.token, { interval: "month", acceptTerms: true })).json()
        .error,
    ).toBe("premium_not_eligible");
    for (const action of ["sync", "cancel", "resume", "voucher"]) {
      const result = await call("POST", `/v1/premium/${action}`, learner.token);
      expect(result.statusCode, action).toBe(403);
      expect(result.json().error, action).toBe("premium_not_eligible");
    }
    expect((await call("GET", "/v1/pro", learner.token)).json()).toEqual({ pro: false, eligible: false });

    // The portal tells the web app, which hides the rest.
    expect((await call("GET", "/v1/portal/context?host=localhost")).json().operator.mode).toBe("single");

    // Back to a service: all of it returns.
    await mode("saas");
    expect(((await call("GET", "/v1/auth/methods")).json() as { signup: boolean }).signup).toBe(true);
    expect(
      ((await call("GET", "/v1/admin/organisation/contracts", owner.token)).json() as OrganisationContractsView).inUse,
    ).toBe(true);
  });
});
