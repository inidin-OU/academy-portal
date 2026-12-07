import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  OrganisationProfileView,
  PaymentOptions,
  PublicCourseDetail,
  PublicCourseOffers,
} from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { withTenant } from "../src/db/client.js";
import { confirmCourseOrder, confirmOrder } from "../src/modules/commerce/confirmation.js";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  draftCourse,
  operatorSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
  companionHomeOf,
} from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://academy.example.com" });
}, 120000);
afterAll(async () => {
  await ctx.close();
});

const call = (who: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

/** An organisation with a paid course in its public catalogue. */
async function shop() {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { course } = await draftCourse(ctx.app, owner.token, "Paid course");
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  expect(
    (
      await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, {
        listedPublicly: true,
        priceCents: 4900,
        currency: "eur",
        access: "restricted",
      })
    ).statusCode,
  ).toBe(200);
  return { owner, course };
}

describe("buying as a consumer (ADR 0278)", () => {
  it("lets nobody under 18 start a purchase, at any checkout", async () => {
    const { owner, course } = await shop();
    const minor = await addUser(ctx.app, owner, "student");
    // The age group the organisation set, on the person's account (ADR 0274).
    const ageOf = async (userId: string, group: string) => ctx.services
      .sql`insert into account_age_status (account_id, org_group, org_source, org_at)
      values ((select account_id from users where id = ${userId}), ${group}, 'organisation', now())`;
    await ageOf(minor.user.id, "16_17");
    for (const [url, payload] of [
      [`/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true }],
      [
        `/v1/courses/${course.id}/invoice`,
        {
          waiver: true,
          waiverAcknowledged: true,
          billing: { name: "Mia", line1: "Weg 1", postalCode: "10115", city: "Berlin", country: "DE" },
        },
      ],
      [`/v1/live-sessions/${crypto.randomUUID()}/checkout`, {}],
      [`/v1/mentoring/packages/${crypto.randomUUID()}/checkout`, {}],
      [`/v1/course-offers/${crypto.randomUUID()}/checkout`, { waiver: true, waiverAcknowledged: true }],
    ] as const) {
      const res = await call(minor, "POST", url, payload);
      expect(res.statusCode, `${url}: ${res.body}`).toBe(403);
      expect(res.json().error).toBe("minor_purchase");
    }
    // An adult gets past the age check (and stops at the missing payment account).
    const adult = await addUser(ctx.app, owner, "student");
    await ageOf(adult.user.id, "18_plus");
    expect(
      (
        await call(adult, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).not.toBe("minor_purchase");
  });

  it("says whether the price includes VAT, and why not in the seller's own words (ADR 0287)", async () => {
    const { owner, course } = await shop();
    const detail = async () =>
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/public/orgs/${owner.slug}/courses/${course.id}`,
          headers: bearer(owner.token),
        })
      ).json() as PublicCourseDetail;
    const offers = async () =>
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/public/orgs/${owner.slug}/course-offers`,
          headers: bearer(owner.token),
        })
      ).json() as PublicCourseOffers;
    expect((await detail()).vat).toEqual({ mode: "included", reason: null });
    // Selling on its own account as a small business: no VAT, no reason given yet.
    await ctx.services
      .sql`insert into payment_settings (tenant_id, secret_key, webhook_secret, key_hint, small_business, invoice_payment)
      values (${owner.user.tenantId}, 'sealed', 'sealed', 'sk_test_…1234', true, true)`;
    expect((await detail()).vat).toEqual({ mode: "none", reason: null });
    // The reason, saved in the payment settings, follows under every price: the course, its bundles, payment on invoice.
    const reason = "Steuerbefreit nach § 19 UStG";
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments", {
          automaticTax: false,
          invoices: true,
          smallBusiness: true,
          vatNote: `  ${reason} `,
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(owner, "GET", "/v1/admin/payments")).json()).toMatchObject({
      smallBusiness: true,
      vatNote: reason,
    });
    expect((await detail()).vat).toEqual({ mode: "none", reason });
    expect((await offers()).vat).toEqual({ mode: "none", reason });
    expect(((await call(owner, "GET", "/v1/payments/options")).json() as PaymentOptions).invoice?.vat).toEqual({
      mode: "none",
      reason,
    });
    // Too long a reason is refused.
    expect(
      (
        await call(owner, "PUT", "/v1/admin/payments", {
          automaticTax: false,
          invoices: true,
          smallBusiness: true,
          vatNote: "x".repeat(301),
        })
      ).statusCode,
    ).toBe(400);
    // VAT again, with Stripe Tax: by the buyer's country. The reason is kept for later but not shown.
    expect(
      (await call(owner, "PUT", "/v1/admin/payments", { automaticTax: true, invoices: true, smallBusiness: false }))
        .statusCode,
    ).toBe(200);
    expect((await detail()).vat).toEqual({ mode: "included_by_country", reason: null });
    expect((await call(owner, "GET", "/v1/admin/payments")).json().vatNote).toBe(reason);
    // Without Stripe Tax: included.
    expect(
      (await call(owner, "PUT", "/v1/admin/payments", { automaticTax: false, invoices: true, smallBusiness: false }))
        .statusCode,
    ).toBe(200);
    expect((await detail()).vat).toEqual({ mode: "included", reason: null });
  });

  it("confirms a course on request bought with money once, with the seller, the waiver and the Academy's texts", async () => {
    const email = `${uniqueSlug("order")}@checkout.test`;
    const session = await operatorSession(ctx, email);
    const [a] = await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`;
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const inside = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/public/orgs/${owner.slug}/join`,
        headers: bearer(session.token),
      })
    ).json() as AuthResponse;
    const [o] = await ctx.services.sql<{ id: string }[]>`
      insert into course_orders (account_id, tenant_id, user_id, size, pay, amount_cents, currency, status, waiver_at, paid_at)
      values (${a!.id}, ${owner.user.tenantId}, ${inside.user.id}, 'short', 'money', 1690, 'eur', 'started', '2026-11-09T10:00:00Z', now()) returning id`;
    const mails = ctx.services.mailer as MemoryMailer;
    const before = mails.sent.length;
    await confirmCourseOrder(
      { sql: ctx.services.sql, config: { ...ctx.config, webUrl: "https://academy.example.com" }, mailer: mails },
      o!.id,
    );
    const mail = mails.last(email)!;
    expect(mail.subject).toContain("Course on request");
    expect(mail.text).toContain("Price: €16.90");
    expect(mail.text).toMatch(/Seller: .+, which runs the Academy\./);
    expect(mail.text).toContain("you lose your right of withdrawal");
    expect(mail.text).toContain("https://academy.example.com/legal/sales");
    expect(mail.text).toContain("https://academy.example.com/withdrawal");
    await confirmCourseOrder({ sql: ctx.services.sql, config: ctx.config, mailer: mails }, o!.id);
    expect(mails.sent.length).toBe(before + 1);
  });
});

const CONSENT = (seller: string) =>
  `“I expressly consent to ${seller} beginning to supply the purchased digital course content before the end of the 14-day withdrawal period.”`;
const ACKNOWLEDGED =
  "“I acknowledge that I will lose my right of withdrawal once supply of the digital content begins.”";

describe("two withdrawal confirmations for digital content (ADR 0285)", () => {
  /** The platform's Stripe, as a double: a Checkout Session for every course on request. */
  const sessions: URLSearchParams[] = [];
  const fakeStripe: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const n = sessions.push(new URLSearchParams(body));
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ id: `cs_order_${n}`, url: `https://checkout.stripe.test/pay/cs_order_${n}` }));
    });
  });
  let paid: TestContext;
  beforeAll(async () => {
    await new Promise<void>((r) => fakeStripe.listen(0, "127.0.0.1", r));
    const port = (fakeStripe.address() as AddressInfo).port;
    paid = await createTestApp({
      webUrl: "https://academy.example.com",
      stripe: {
        secretKey: "sk_test_orders",
        webhookSecret: "whsec_test_orders",
        apiUrl: `http://127.0.0.1:${port}`,
        automaticTax: false,
        invoices: false,
      },
    });
  }, 120000);
  afterAll(async () => {
    await paid?.close();
    fakeStripe.close();
  });

  it("asks both statements for a course on request the platform sells, and the email quotes both word for word", async () => {
    const owner = await signup(paid.app);
    await publishOrganisation(paid.app, owner);
    const email = `${uniqueSlug("two")}@checkout.test`;
    const learner = await catalogLearner(paid, owner.slug, { email });
    // A free learner's wish is in their companion's home, the platform's (ADR 0352).
    const home = await companionHomeOf(paid, learner);
    const [wish] = await withTenant(
      paid.services.sql,
      home,
      (tx) => tx<{ id: string }[]>`
      insert into companion_wishes (tenant_id, user_id, status, brief) values (${home.tenantId}, ${home.userId}, 'confirmed', '{}') returning id`,
    );
    const order = (payload: object) =>
      paid.app.inject({
        method: "POST",
        url: "/v1/companion/orders",
        headers: bearer(learner.token),
        payload: { wishId: wish!.id, size: "short", ...payload },
      });
    for (const payload of [
      {},
      { waiver: true },
      { waiverAcknowledged: true },
      { waiver: false, waiverAcknowledged: true },
    ]) {
      const refused = await order(payload);
      expect(refused.statusCode, refused.body).toBe(400);
      expect(refused.json().error).toBe("waiver_required");
    }
    expect(sessions).toHaveLength(0);
    const placed = await order({ waiver: true, waiverAcknowledged: true });
    expect(placed.statusCode, placed.body).toBe(201);
    expect(placed.json().checkoutUrl).toContain("checkout.stripe.test");
    const [row] = await paid.services.sql<{ id: string; waiverAt: Date | null; waiverTwoStep: boolean }[]>`
      select id, waiver_at, waiver_two_step from course_orders where id = ${placed.json().orderId as string}`;
    expect(row).toMatchObject({ waiverTwoStep: true, waiverAt: expect.any(Date) });
    await paid.services.sql`update course_orders set status = 'started', paid_at = now() where id = ${row!.id}`;
    const mails = paid.services.mailer as MemoryMailer;
    await confirmCourseOrder({ sql: paid.services.sql, config: paid.config, mailer: mails }, row!.id);
    const text = mails.last(email)!.text;
    expect(text).toMatch(/On .+ you gave these two statements:/);
    // The seller the boxes named: the operator's company, else the product's name.
    expect(text).toMatch(
      /“I expressly consent to .+ beginning to supply the purchased digital course content before the end of the 14-day withdrawal period\.”/,
    );
    expect(text).toContain(ACKNOWLEDGED);
    expect(text).not.toContain("you asked for access to start at once");
  });

  it("asks both of an organisation with its seat in the EU/EEA or none given, which cannot switch them off", async () => {
    const { owner, course } = await shop();
    const detail = async () =>
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/public/orgs/${owner.slug}/courses/${course.id}`,
          headers: bearer(owner.token),
        })
      ).json() as PublicCourseDetail;
    expect((await detail()).waiverConfirmations).toBe(true);
    const profile = async () =>
      ((await call(owner, "GET", "/v1/admin/organisation")).json() as OrganisationProfileView).organisation;
    expect(await profile()).toMatchObject({
      seatCountry: null,
      withdrawalConfirmations: true,
      withdrawalConfirmationsRequired: true,
    });
    for (const body of [
      { withdrawalConfirmations: false },
      { seatCountry: "EE", withdrawalConfirmations: false },
      { seatCountry: "no", withdrawalConfirmations: false },
    ]) {
      const res = await call(owner, "PATCH", "/v1/admin/organisation", body);
      expect(res.statusCode, res.body).toBe(400);
      expect(res.json().error).toBe("withdrawal_confirmations_required");
    }
    expect((await call(owner, "PATCH", "/v1/admin/organisation", { seatCountry: "de" })).statusCode).toBe(200);
    expect(await profile()).toMatchObject({
      seatCountry: "DE",
      effectiveSeatCountry: "DE",
      withdrawalConfirmations: true,
      withdrawalConfirmationsRequired: true,
    });
    const buyer = await addUser(ctx.app, owner, "student");
    const billing = { name: "Mia", line1: "Weg 1", postalCode: "10115", city: "Berlin", country: "DE" };
    for (const [url, extra] of [
      [`/v1/courses/${course.id}/checkout`, {}],
      [`/v1/courses/${course.id}/invoice`, { billing }],
    ] as const) {
      const once = await call(buyer, "POST", url, { waiver: true, ...extra });
      expect(once.json().error, `${url}: ${once.body}`).toBe("waiver_required");
      // With both it gets past the statements (and stops at the missing payment account).
      expect(
        (await call(buyer, "POST", url, { waiver: true, waiverAcknowledged: true, ...extra })).json().error,
      ).not.toBe("waiver_required");
    }
  });

  it("lets an organisation with its seat outside the EU/EEA ask for the single waiver only", async () => {
    const { owner, course } = await shop();
    // The marketplace seller's country stands in while no seat is given.
    await ctx.services.sql`insert into marketplace_sellers (tenant_id, country) values (${owner.user.tenantId}, 'CH')`;
    const off = await call(owner, "PATCH", "/v1/admin/organisation", { withdrawalConfirmations: false });
    expect(off.statusCode, off.body).toBe(200);
    expect((off.json() as OrganisationProfileView).organisation).toMatchObject({
      seatCountry: null,
      sellerCountry: "CH",
      effectiveSeatCountry: "CH",
      withdrawalConfirmations: false,
      withdrawalConfirmationsRequired: false,
    });
    const detail = (
      await ctx.app.inject({
        method: "GET",
        url: `/v1/public/orgs/${owner.slug}/courses/${course.id}`,
        headers: bearer(owner.token),
      })
    ).json() as PublicCourseDetail;
    expect(detail.waiverConfirmations).toBe(false);
    const buyer = await addUser(ctx.app, owner, "student");
    expect((await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {})).json().error).toBe("waiver_required");
    expect((await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true })).json().error).not.toBe(
      "waiver_required",
    );
    // A seat given in the EU brings them back, whatever was chosen.
    expect((await call(owner, "PATCH", "/v1/admin/organisation", { seatCountry: "AT" })).statusCode).toBe(200);
    expect((await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true })).json().error).toBe(
      "waiver_required",
    );
    expect(
      (await call(owner, "PATCH", "/v1/admin/organisation", { seatCountry: "US", withdrawalConfirmations: false }))
        .statusCode,
    ).toBe(200);
    expect((await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, { waiver: true })).json().error).not.toBe(
      "waiver_required",
    );
  });

  it("quotes both statements with the organisation as seller in the confirmation of its sale", async () => {
    const { owner, course } = await shop();
    const buyer = await addUser(ctx.app, owner, "student");
    const [o] = await ctx.services.sql<{ id: string }[]>`
      insert into orders (tenant_id, course_id, user_id, amount_cents, currency, customer_email, status, paid_at, waiver_at, waiver_kind, waiver_two_step)
      values (${owner.user.tenantId}, ${course.id}, ${buyer.user.id}, 4900, 'eur', ${buyer.user.email}, 'paid', now(), '2026-11-09T10:00:00Z', 'content', true) returning id`;
    const mails = ctx.services.mailer as MemoryMailer;
    await confirmOrder(
      { sql: ctx.services.sql, config: ctx.config, mailer: mails },
      { tenantId: owner.user.tenantId, orderId: o!.id, userId: buyer.user.id },
    );
    const [org] = await ctx.services.sql<
      { name: string }[]
    >`select name from tenants where id = ${owner.user.tenantId}`;
    const text = mails.last(buyer.user.email)!.text;
    expect(text).toMatch(/On .+ you gave these two statements:/);
    expect(text).toContain(CONSENT(org!.name));
    expect(text).toContain(ACKNOWLEDGED);
  });
});
