import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  OrganisationAudienceView,
  OrganisationProfileView,
  OrganisationTodosView,
  PrivacyNoticeView,
} from "@academy/contracts";
import { checksFor } from "../src/modules/organisation/audience-guard.js";
import {
  LEGAL_TEXTS,
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  signup,
  signupWith,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/*
 * Who an organisation serves (ADR 0485): only its own people, or outsiders too. Internal
 * organisations publish nothing and sell nothing, and are never asked for the texts that go with
 * it; external ones need those texts before their page goes online or anything there has a price.
 */

let ctx: TestContext;

const call = (u: AuthResponse, method: "GET" | "PATCH" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const audience = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/admin/organisation/audience")).json<OrganisationAudienceView>();
const todos = async (u: AuthResponse) =>
  (await call(u, "GET", "/v1/admin/todos")).json<OrganisationTodosView>().todos.map((t) => t.kind);
const later = () => new Date(Date.now() + 86_400_000).toISOString();

/** A published course of the organisation, to list or price. */
async function course(owner: AuthResponse) {
  const draft = await draftCourse(ctx.app, owner.token, "Erste Hilfe");
  expect((await call(owner, "POST", `/v1/courses/${draft.course.id}/publish`)).statusCode).toBe(200);
  return draft.course.id;
}

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());

describe("the answer at sign-up", () => {
  it("is kept and counts as confirmed; without an answer the organisation is internal", async () => {
    const internal = await signup(ctx.app, uniqueSlug(), { audience: "internal" });
    expect(await audience(internal)).toMatchObject({
      audience: "internal",
      confirmation: { byName: "Owner" },
      outside: { published: false, externalLearners: 0, pricedOffers: 0, activeSubscriptions: 0 },
    });
    expect(await todos(internal)).toEqual([]);

    const slug = uniqueSlug();
    const plain = await signupWith(ctx.app, {
      tenantName: `Org ${slug}`,
      tenantSlug: slug,
      ownerName: "Owner",
      ownerEmail: `owner@${slug}.test`,
      acceptTerms: true,
    });
    expect(plain.statusCode, plain.body).toBe(201);
    expect((await audience(plain.json<AuthResponse>())).audience).toBe("internal");
  });

  it("asks administrators once to check an audience the data gave", async () => {
    const owner = await signup(ctx.app);
    await ctx.services.sql`update tenants set audience_set_at = null where id = ${owner.user.tenantId}`;
    expect(await todos(owner)).toContain("audience_unconfirmed");
    const res = await call(owner, "PUT", "/v1/admin/organisation/audience", { audience: "external" });
    expect(res.statusCode, res.body).toBe(200);
    expect(await todos(owner)).not.toContain("audience_unconfirmed");
  });
});

describe("an internal organisation", () => {
  let owner: AuthResponse & { slug: string };
  let courseId: string;
  beforeAll(async () => {
    owner = await signup(ctx.app, uniqueSlug(), { audience: "internal" });
    courseId = await course(owner);
  });

  it("publishes no page, lists no course and sets no price", async () => {
    const page = await call(owner, "PATCH", "/v1/admin/organisation", { published: true, legal: LEGAL_TEXTS });
    expect(page.statusCode).toBe(409);
    expect(page.json().error).toBe("internal_only");
    expect((await call(owner, "GET", "/v1/admin/organisation")).json<OrganisationProfileView>()).toMatchObject({
      audience: "internal",
      organisation: { published: false },
    });
    for (const body of [{ listedPublicly: true }, { priceCents: 4900, currency: "eur" }]) {
      const res = await call(owner, "PATCH", `/v1/courses/${courseId}/settings`, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(409);
      expect(res.json().error).toBe("internal_only");
    }
    // Who may take it inside the organisation is its own matter.
    expect(
      (await call(owner, "PATCH", `/v1/courses/${courseId}/settings`, { access: "organisation" })).statusCode,
    ).toBe(200);
  });

  it("offers no paid or public live session, no priced mentoring and puts no trainers on a page", async () => {
    const live = { title: "Kick-off", scheduledStart: later(), kind: "online", location: "" };
    expect((await call(owner, "POST", "/v1/live-sessions", { ...live, priceCents: 2000 })).statusCode).toBe(409);
    expect((await call(owner, "POST", "/v1/live-sessions", { ...live, visibility: "public" })).statusCode).toBe(409);
    expect((await call(owner, "POST", "/v1/live-sessions", live)).statusCode).toBe(201);

    const mentor = await addUser(ctx.app, owner, ["mentor", "accounting"]);
    const priced = { title: "Start", sessions: 3, priceCents: 24000 };
    expect((await call(mentor, "POST", "/v1/mentors/me/packages", priced)).statusCode).toBe(409);
    expect((await call(mentor, "POST", "/v1/mentors/me/packages", { title: "Start", sessions: 3 })).statusCode).toBe(
      201,
    );

    const trainers = await call(owner, "PATCH", "/v1/admin/organisation", { trainerIds: [owner.user.id] });
    expect(trainers.json().error).toBe("internal_only");
  });

  it("has no sales administration and sells nothing", async () => {
    expect((await call(owner, "POST", "/v1/admin/vouchers", { percentOff: 20 })).json().error).toBe("internal_only");
    expect((await call(owner, "PUT", "/v1/admin/payments/invoice", { enabled: true })).json().error).toBe(
      "internal_only",
    );
    // A price from before (set here behind the API's back) sells nothing either.
    await ctx.services.sql`update courses set price_cents = 4900 where id = ${courseId}`;
    const buy = await call(owner, "POST", `/v1/courses/${courseId}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(buy.json().error).toBe("internal_only");
    await ctx.services.sql`update courses set price_cents = null where id = ${courseId}`;
  });

  it("is never asked for a privacy notice; members see it as internal", async () => {
    expect(await todos(owner)).not.toContain("privacy_notice_missing");
    const view = (await call(owner, "GET", "/v1/me/privacy-notice")).json<PrivacyNoticeView>();
    expect(view.organisation).toMatchObject({ audience: "internal", privacy: null });
  });
});

describe("an external organisation needs its texts", () => {
  it("to publish its page, and a seller's texts for prices while it is online", async () => {
    const owner = await signup(ctx.app);
    const courseId = await course(owner);
    const bare = await call(owner, "PATCH", "/v1/admin/organisation", { published: true });
    expect(bare.statusCode).toBe(409);
    expect(bare.json()).toMatchObject({ error: "legal_texts_required", missing: ["imprint", "privacy"] });

    const { imprint, privacy } = LEGAL_TEXTS;
    const online = await call(owner, "PATCH", "/v1/admin/organisation", {
      published: true,
      legal: { imprint, privacy },
    });
    expect(online.statusCode, online.body).toBe(200);
    expect(await todos(owner)).not.toContain("legal_texts_missing");

    const price = await call(owner, "PATCH", `/v1/courses/${courseId}/settings`, { priceCents: 4900, currency: "eur" });
    expect(price.json()).toMatchObject({ error: "legal_texts_required", missing: ["sales", "withdrawal"] });
    expect((await call(owner, "PATCH", "/v1/admin/organisation", { legal: LEGAL_TEXTS })).statusCode).toBe(200);
    expect(
      (await call(owner, "PATCH", `/v1/courses/${courseId}/settings`, { priceCents: 4900, currency: "eur" }))
        .statusCode,
    ).toBe(200);
  });

  it("keeps what was online before, with a to-do while a text is missing", async () => {
    const owner = await signup(ctx.app);
    expect(
      (await call(owner, "PATCH", "/v1/admin/organisation", { published: true, legal: LEGAL_TEXTS })).statusCode,
    ).toBe(200);
    await ctx.services.sql`update organisation_profiles set legal = '{}' where tenant_id = ${owner.user.tenantId}`;
    expect(await todos(owner)).toEqual(expect.arrayContaining(["privacy_notice_missing", "legal_texts_missing"]));
    expect(
      (await call(owner, "GET", "/v1/admin/organisation")).json<OrganisationProfileView>().organisation.published,
    ).toBe(true);
  });
});

describe("changing to internal", () => {
  it("needs the statement, ends new outside business and keeps the rest", async () => {
    const owner = await signup(ctx.app);
    const courseId = await course(owner);
    expect(
      (await call(owner, "PATCH", "/v1/admin/organisation", { published: true, legal: LEGAL_TEXTS })).statusCode,
    ).toBe(200);
    await call(owner, "PATCH", `/v1/courses/${courseId}/settings`, {
      listedPublicly: true,
      priceCents: 4900,
      currency: "eur",
    });
    expect((await audience(owner)).outside).toMatchObject({ published: true, pricedOffers: 1 });

    const unsaid = await call(owner, "PUT", "/v1/admin/organisation/audience", { audience: "internal" });
    expect(unsaid.statusCode).toBe(422);
    expect(unsaid.json().error).toBe("staff_informed_required");

    const res = await call(owner, "PUT", "/v1/admin/organisation/audience", {
      audience: "internal",
      staffInformed: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<OrganisationAudienceView>()).toMatchObject({
      audience: "internal",
      outside: { published: false, pricedOffers: 0 },
    });
    const [c] = await ctx.services.sql<{ listedPublicly: boolean; priceCents: number | null }[]>`
      select listed_publicly, price_cents from courses where id = ${courseId}`;
    expect(c).toEqual({ listedPublicly: false, priceCents: null });
    // The texts stay stored, for buyers from before and a later change back.
    expect(
      (await call(owner, "GET", "/v1/admin/organisation")).json<OrganisationProfileView>().organisation.legal,
    ).toHaveProperty("imprint");
    const [log] = await ctx.services.sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'organisation.audience_changed'`;
    expect(log?.details).toMatchObject({ from: "external", to: "internal", staffInformed: true });
  });

  it("is for global administrators in the portal only", async () => {
    const owner = await signup(ctx.app);
    const accountant = await addUser(ctx.app, owner, "accounting");
    expect((await call(accountant, "GET", "/v1/admin/organisation/audience")).statusCode).toBe(200);
    expect(
      (await call(accountant, "PUT", "/v1/admin/organisation/audience", { audience: "external" })).statusCode,
    ).toBe(403);
  });
});

describe("the routes the guard covers", () => {
  it("names the sales administration's writes, the checkouts and the outside offers", () => {
    expect(checksFor("/v1/admin/payments/route", "PUT")).toHaveLength(1);
    expect(checksFor("/v1/admin/payments", "DELETE")).toHaveLength(0);
    expect(checksFor("/v1/admin/vouchers", "GET")).toHaveLength(0);
    expect(checksFor("/v1/courses/:id/checkout", "POST")).toHaveLength(1);
    expect(checksFor("/v1/courses/:id/enroll", "POST")).toHaveLength(0);
    expect(checksFor("/v1/live-series", "POST")).toHaveLength(1);
    expect(checksFor("/v1/admin/course-offers/:id/status", "PUT")).toHaveLength(2);
  });
});
