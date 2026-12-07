// Course offers when things go wrong: lost webhooks, provider failures, odd invoices, the account lock, erasure,
// and vouchers on offers. One part of the course offer tests (see course-offers.test.ts).
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import type { AuthResponse, CourseOffer } from "@academy/contracts";
import { signWebhook } from "../src/payments/stripe.js";
import { refreshPurchase, sweepCourseOffers } from "../src/modules/commerce/offers.js";
import { loadConfig } from "../src/config.js";

const WHSEC = "whsec_courseoffertestsecret";
const sessions = new Map<string, any>(),
  subscriptions = new Map<string, any>(),
  intents = new Map<string, any>();
const coupons = new Map<string, any>(),
  idempotency = new Map<string, any>(),
  requests: { path: string; method: string; form: URLSearchParams; version: string }[] = [];
let failAfterCreate = false,
  down = false;
const stripe = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => {
    body += c;
  });
  req.on("end", () => {
    const path = req.url!.split("?")[0]!,
      method = req.method!,
      f = new URLSearchParams(body);
    requests.push({ path, method, form: f, version: String(req.headers["stripe-version"]) });
    const send = (status: number, value: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (path === "/v1/account")
      return send(200, {
        id: req.headers.authorization?.includes("replacement") ? "acct_replaced" : "acct_offers",
        settings: { dashboard: { display_name: "Offers" } },
      });
    if (down) return send(503, { error: { message: "offline" } });
    const key = String(req.headers["idempotency-key"] ?? "");
    if (method === "POST" && path === "/v1/coupons") {
      const c = { id: "co_" + randomUUID(), form: Object.fromEntries(f) };
      coupons.set(c.id, c);
      return send(200, c);
    }
    if (method === "POST" && path === "/v1/checkout/sessions") {
      if (idempotency.has(key)) return send(200, idempotency.get(key));
      const id = "cs_" + randomUUID(),
        purchase = f.get("metadata[academy_offer_purchase]")!,
        tenant = f.get("metadata[tenant_id]")!;
      const s = {
        id,
        url: `https://checkout.stripe.test/${id}`,
        mode: f.get("mode"),
        status: "open",
        payment_status: "unpaid",
        metadata: { academy_offer_purchase: purchase, tenant_id: tenant },
        customer: "cus_" + purchase,
        amount_total: Number(f.get("line_items[0][price_data][unit_amount]")),
        currency: f.get("line_items[0][price_data][currency]"),
        form: Object.fromEntries(f),
      };
      // A coupon takes its discount off the total, as Stripe does.
      const c = coupons.get(f.get("discounts[0][coupon]") ?? "");
      if (c)
        s.amount_total -= c.form.percent_off
          ? Math.floor((s.amount_total * Number(c.form.percent_off)) / 100)
          : Math.min(Number(c.form.amount_off), s.amount_total);
      sessions.set(id, s);
      idempotency.set(key, s);
      if (failAfterCreate) {
        failAfterCreate = false;
        return send(503, { error: { message: "lost response" } });
      }
      return send(200, s);
    }
    if (path.startsWith("/v1/checkout/sessions/")) {
      const id = path.split("/")[4]!,
        s = sessions.get(id);
      if (!s) return send(404, { error: { message: "missing" } });
      if (path.endsWith("/expire")) s.status = "expired";
      return send(200, s);
    }
    if (path.startsWith("/v1/subscriptions/")) {
      const s = subscriptions.get(path.split("/")[3]!);
      if (!s) return send(404, { error: { message: "missing" } });
      if (method === "DELETE") s.status = "canceled";
      if (method === "POST" && f.has("discounts[0][coupon]")) s.discounts = [f.get("discounts[0][coupon]")];
      else if (method === "POST") s.cancel_at_period_end = f.get("cancel_at_period_end") === "true";
      return send(200, s);
    }
    if (path.startsWith("/v1/payment_intents/")) return send(200, intents.get(path.split("/")[3]!));
    if (path === "/v1/billing_portal/configurations") return send(200, { id: "bpc_offers" });
    if (path === "/v1/billing_portal/sessions")
      return send(200, { id: "bps_" + randomUUID(), url: "https://billing.stripe.test/session" });
    send(404, { error: { message: "unhandled" } });
  });
});
let ctx: TestContext,
  owner: AuthResponse & { slug: string },
  other: AuthResponse & { slug: string },
  buyer: AuthResponse,
  courses: string[];
let testConfig: ReturnType<typeof loadConfig>;
const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const deps = () => ({
  sql: ctx.services.sql,
  keyring: ctx.services.keyring,
  kms: ctx.services.kms,
  config: testConfig,
});
async function createOffer(interval: "once" | "month" | "year" = "once") {
  const made = await call("POST", "/v1/admin/course-offers", owner.token, {
    title: `Offer ${randomUUID()}`,
    summary: "Two courses",
    courseIds: courses,
    amountCents: 1900,
    currency: "eur",
    interval,
  });
  expect(made.statusCode, made.body).toBe(201);
  const offer = made.json().offer as CourseOffer;
  const published = await call("PUT", `/v1/admin/course-offers/${offer.id}/status`, owner.token, {
    status: "published",
  });
  expect(published.statusCode, published.body).toBe(200);
  return offer;
}
async function checkout(offer: CourseOffer, user = buyer, voucher?: string) {
  const response = await call("POST", `/v1/course-offers/${offer.id}/checkout`, user.token, {
    waiver: true,
    waiverAcknowledged: true,
    ...(voucher ? { voucher } : {}),
  });
  expect(response.statusCode, response.body).toBe(200);
  const id = response.json().purchaseId as string;
  const session = [...sessions.values()].find((s) => s.metadata.academy_offer_purchase === id)!;
  return { id, session, offer };
}
type Purchase = Awaited<ReturnType<typeof checkout>>;
function paid(p: Purchase, from = Math.floor(Date.now() / 1000) - 60, until = Math.floor(Date.now() / 1000) + 3600) {
  const s = p.session,
    pi = {
      id: "pi_" + randomUUID(),
      latest_charge: { id: "ch_" + randomUUID(), refunded: false, receipt_url: "https://pay.stripe.test/receipt" },
    };
  intents.set(pi.id, pi);
  s.status = "complete";
  s.payment_status = "paid";
  const subId = s.subscription ?? "sub_" + randomUUID();
  const invoice = {
    id: "in_" + randomUUID(),
    status: "paid",
    currency: "eur",
    amount_paid: 1900,
    total: 1900,
    post_payment_credit_notes_amount: 0,
    status_transitions: { paid_at: from },
    hosted_invoice_url: "https://invoice.stripe.test/receipt",
    payment_intent: pi,
    lines: {
      has_more: false,
      data: [
        {
          subscription: subId,
          proration: false,
          quantity: 1,
          price: { unit_amount: 1900, currency: "eur", recurring: { interval: p.offer.interval, interval_count: 1 } },
          period: { start: from, end: until },
        },
      ],
    },
  };
  if (p.offer.interval === "once") {
    s.payment_intent = pi;
    s.invoice = invoice;
  } else {
    s.subscription = subId;
    const sub = subscriptions.get(subId) ?? { id: subId, metadata: s.metadata, customer: s.customer };
    Object.assign(sub, {
      status: "active",
      cancel_at_period_end: false,
      current_period_start: from,
      current_period_end: until,
      latest_invoice: invoice,
    });
    subscriptions.set(subId, sub);
  }
  return { pi, invoice, sub: subscriptions.get(subId) };
}
function hook(type: string, obj: object, tenant = owner.user.tenantId, secret = WHSEC) {
  const body = JSON.stringify({ id: "evt_" + randomUUID(), type, data: { object: obj } });
  return ctx.app.inject({
    method: "POST",
    url: `/v1/payments/stripe/webhook/${tenant}`,
    headers: { "content-type": "application/json", "stripe-signature": signWebhook(body, secret) },
    payload: body,
  });
}
const access = async (course = courses[0]!, user = buyer) =>
  (await call("GET", `/v1/courses/${course}/access`, user.token)).json().access;
const view = async (p: Purchase, user = buyer) =>
  (await call("GET", "/v1/me/course-offers", user.token)).json().purchases.find((x: any) => x.id === p.id);
/* oxlint-disable vitest/no-standalone-expect -- a copy of the hook in course-offers.test.ts, whose expects are counted there once. */
beforeAll(async () => {
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  testConfig = {
    ...loadConfig(),
    logLevel: "silent",
    stripeApiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.test",
  };
  ctx = await createTestApp(testConfig);
  owner = await signup(ctx.app);
  other = await signup(ctx.app);
  buyer = await addUser(ctx.app, owner, "student");
  for (const org of [owner, other]) {
    await publishOrganisation(ctx.app, org);
    const configured = await call("PUT", "/v1/admin/payments", org.token, {
      secretKey: "sk_test_courseofferabcdefghijkl",
      webhookSecret: WHSEC,
      automaticTax: false,
      invoices: true,
      smallBusiness: false,
    });
    expect(configured.statusCode, configured.body).toBe(200);
  }
  courses = [];
  for (const title of ["Bundle first", "Bundle second"]) {
    const { course } = await draftCourse(ctx.app, owner.token, title);
    expect((await call("POST", `/v1/courses/${course.id}/publish`, owner.token)).statusCode).toBe(200);
    expect(
      (
        await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, {
          listedPublicly: true,
          priceCents: 4900,
        })
      ).statusCode,
    ).toBe(200);
    courses.push(course.id);
  }
});
/* oxlint-enable vitest/no-standalone-expect */
afterAll(async () => {
  await ctx?.close();
  stripe.close();
});

describe("immutable course offers and paid access", () => {
  it("does not use future paid periods early and recovers a lost early webhook with the worker", async () => {
    const p = await checkout(await createOffer("month")),
      now = Math.floor(Date.now() / 1000);
    paid(p, now + 3600, now + 7200);
    await ctx.services.sql`update course_offer_purchases set synced_at = 'epoch' where id = ${p.id}`;
    await sweepCourseOffers(deps(), { error: () => {} });
    expect((await view(p)).payments).toHaveLength(1);
    expect((await view(p)).access).toBe(false);
  });
  it("provider failures preserve paid rights and return a retryable webhook response", async () => {
    const p = await checkout(await createOffer());
    paid(p);
    await hook("checkout.session.completed", { id: p.session.id });
    down = true;
    try {
      expect((await hook("checkout.session.completed", { id: p.session.id })).statusCode).toBeGreaterThanOrEqual(500);
    } finally {
      down = false;
    }
    expect((await view(p)).access).toBe(true);
    expect((await view(p)).syncError).toBe(true);
  });
  it("allows a new Checkout after a canonically failed delayed payment", async () => {
    const offer = await createOffer(),
      p = await checkout(offer);
    p.session.status = "complete";
    p.session.payment_status = "unpaid";
    p.session.payment_intent = { id: "pi_failed_" + randomUUID(), status: "requires_payment_method" };
    const failed = await hook("checkout.session.async_payment_failed", { id: p.session.id });
    expect(failed.statusCode, failed.body).toBe(200);
    expect((await view(p)).status).toBe("failed");
    expect((await view(p)).access).toBe(false);
    expect((await checkout(offer)).id).not.toBe(p.id);
  });
  it("keeps cancellation available when a new invoice has unexpected pricing", async () => {
    const p = await checkout(await createOffer("month")),
      state = paid(p);
    state.invoice.lines.data[0]!.price.unit_amount = 1;
    expect((await hook("checkout.session.completed", { id: p.session.id })).statusCode).toBeGreaterThanOrEqual(500);
    expect((await view(p)).access).toBe(false);
    const cancelled = await call("POST", `/v1/me/course-offers/${p.id}/cancel`, buyer.token);
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect(state.sub.cancel_at_period_end).toBe(true);
    expect((await view(p)).access).toBe(false);
  });
  it("prevents replacing or disconnecting the Stripe account while purchases are managed", async () => {
    expect((await call("DELETE", "/v1/admin/payments", owner.token)).statusCode).toBe(409);
    const replaced = await call("PUT", "/v1/admin/payments", owner.token, {
      secretKey: "sk_test_replacementabcdefghijkl",
      webhookSecret: WHSEC,
    });
    expect(replaced.statusCode, replaced.body).toBe(409);
  });
  it("exports the purchase and erasure queues a durable cancellation without leaving paid grants or invoice links", async () => {
    const person = await addUser(ctx.app, owner, "student"),
      p = await checkout(await createOffer("month"), person),
      state = paid(p);
    await hook("checkout.session.completed", { id: p.session.id });
    const exported = await call("GET", "/v1/me/export", person.token);
    expect(exported.statusCode, exported.body).toBe(200);
    expect(exported.body).toContain(p.id);
    const erased = await call("DELETE", `/v1/admin/users/${person.user.id}`, owner.token);
    expect(erased.statusCode, erased.body).toBe(200);
    const [row] = await ctx.services
      .sql`select user_id,cancel_requested from course_offer_purchases where id = ${p.id}`;
    expect(row).toMatchObject({ userId: null, cancelRequested: true });
    await refreshPurchase(deps(), owner.user.tenantId, p.id);
    expect(state.sub.status).toBe("canceled");
    const [done] = await ctx.services
      .sql`select status,cancel_requested,checkout_request,checkout_url from course_offer_purchases where id = ${p.id}`;
    expect(done).toMatchObject({ status: "cancelled", cancelRequested: false, checkoutRequest: {}, checkoutUrl: null });
    const [doc] = await ctx.services.sql`select document_url from course_offer_payments where purchase_id = ${p.id}`;
    expect(doc!.documentUrl).toBeNull();
  });
  it("take the organisation's vouchers at checkout, once or for months, and later on a running subscription (ADR 0223)", async () => {
    const voucher = async (body: object) => {
      const r = await call("POST", "/v1/admin/vouchers", owner.token, body);
      expect(r.statusCode, r.body).toBe(201);
      return r.json().voucher;
    };
    const months = await voucher({ percentOff: 25, appliesTo: "offer", duration: "months", durationMonths: 3 });
    expect(months).toMatchObject({ appliesTo: "offer", duration: "months", durationMonths: 3 });
    // A single purchase: the coupon counts once, and the paid total is the discounted one.
    const learner = await addUser(ctx.app, owner, "student");
    const once = await checkout(await createOffer("once"), learner, months.code);
    const coupon = coupons.get(once.session.form["discounts[0][coupon]"])!;
    expect(coupon.form).toMatchObject({ duration: "once", percent_off: "25" });
    expect(once.session.amount_total).toBe(1425);
    paid(once);
    const done = await hook("checkout.session.completed", { id: once.session.id });
    expect(done.statusCode, done.body).toBe(200);
    expect((await view(once, learner)).voucher).toMatchObject({ code: months.code, percentOff: 25 });
    expect(await access(courses[0], learner)).toBe(true);
    // A subscription: the coupon runs for the voucher's months.
    const monthly = await checkout(await createOffer("month"), await addUser(ctx.app, owner, "student"), months.code);
    expect(coupons.get(monthly.session.form["discounts[0][coupon]"])!.form).toMatchObject({
      duration: "repeating",
      duration_in_months: "3",
    });
    // All of a single purchase: Stripe takes no payment and issues an invoice of 0; the purchase opens.
    const all = await voucher({ percentOff: 100, appliesTo: "offer" });
    const tester = await addUser(ctx.app, owner, "student");
    const free = await checkout(await createOffer("once"), tester, all.code);
    expect(free.session.amount_total).toBe(0);
    Object.assign(free.session, {
      status: "complete",
      payment_status: "no_payment_required",
      invoice: { id: "in_" + randomUUID(), hosted_invoice_url: "https://invoice.stripe.test/zero" },
    });
    const zero = await hook("checkout.session.completed", { id: free.session.id });
    expect(zero.statusCode, zero.body).toBe(200);
    expect(await view(free, tester)).toMatchObject({
      status: "active",
      payments: [expect.objectContaining({ amountCents: 0 })],
    });
    expect(await access(courses[0], tester)).toBe(true);

    // Later, on a running course subscription bought without one: from the next payment.
    const later = await addUser(ctx.app, owner, "student");
    const sub = await checkout(await createOffer("month"), later),
      state = paid(sub);
    await hook("checkout.session.completed", { id: sub.session.id });
    const amount = await voucher({ amountOffCents: 500, currency: "eur", appliesTo: "offer" });
    const r = await call("POST", `/v1/me/course-offers/${sub.id}/voucher`, later.token, { code: amount.code });
    expect(r.statusCode, r.body).toBe(200);
    expect(state.sub.discounts).toHaveLength(1);
    expect(coupons.get(state.sub.discounts[0])!.form).toMatchObject({ duration: "once", amount_off: "500" });
    expect(r.json().purchases.find((x: any) => x.id === sub.id).voucher).toMatchObject({
      code: amount.code,
      amountOffCents: 500,
    });
    expect(
      (await call("POST", `/v1/me/course-offers/${sub.id}/voucher`, later.token, { code: months.code })).json().error,
    ).toBe("voucher_active");
    // Not on a single purchase, and not for someone else's purchase.
    expect(
      (await call("POST", `/v1/me/course-offers/${once.id}/voucher`, learner.token, { code: amount.code })).json()
        .error,
    ).toBe("offer_not_subscribed");
    expect(
      (await call("POST", `/v1/me/course-offers/${sub.id}/voucher`, learner.token, { code: amount.code })).statusCode,
    ).toBe(404);
    // The vouchers count their redemptions from course purchases too.
    const list = (await call("GET", "/v1/admin/vouchers", owner.token)).json().vouchers as {
      code: string;
      redeemed: number;
    }[];
    expect(list.find((v) => v.code === months.code)!.redeemed).toBe(2);
    expect(list.find((v) => v.code === amount.code)!.redeemed).toBe(1);
  });
});
