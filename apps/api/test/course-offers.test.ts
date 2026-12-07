// Course offers: admin rights, one Checkout per purchase, payment confirmation, tenants, refunds and subscription
// periods. One part of the course offer tests; failures, erasure and vouchers are in course-offers-failures.test.ts.
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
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
import { withTenant } from "../src/db/client.js";
import { loadConfig } from "../src/config.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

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
afterAll(async () => {
  await ctx?.close();
  stripe.close();
});

describe("immutable course offers and paid access", () => {
  it("requires current admin rights, public courses and tenant ownership", async () => {
    const body = { title: "Invalid", courseIds: courses, amountCents: 1900, interval: "once" };
    expect((await call("POST", "/v1/admin/course-offers", buyer.token, body)).statusCode).toBe(403);
    expect((await call("POST", "/v1/admin/course-offers", other.token, body)).statusCode).toBe(400);
    expect(
      (await call("POST", "/v1/admin/course-offers", owner.token, { ...body, courseIds: [courses[0], courses[0]] }))
        .statusCode,
    ).toBe(400);
    const temp = await addUser(ctx.app, owner, "org_admin");
    await ctx.services.sql`update users set roles = '{student}' where id = ${temp.user.id}`;
    expect((await call("POST", "/v1/admin/course-offers", temp.token, body)).statusCode).toBe(403);
    const anonymous = await call("GET", "/v1/admin/course-offers");
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers["cache-control"]).toBe("no-store");
  });
  it("publishes a fixed bundle and reuses one Checkout for concurrent requests and uncertain failures", async () => {
    const offer = await createOffer();
    failAfterCreate = true;
    expect(
      (
        await call("POST", `/v1/course-offers/${offer.id}/checkout`, buyer.token, {
          waiver: true,
          waiverAcknowledged: true,
        })
      ).statusCode,
    ).toBe(502);
    const replies = await Promise.all([
      call("POST", `/v1/course-offers/${offer.id}/checkout`, buyer.token, { waiver: true, waiverAcknowledged: true }),
      call("POST", `/v1/course-offers/${offer.id}/checkout`, buyer.token, { waiver: true, waiverAcknowledged: true }),
    ]);
    expect(replies.map((x) => x.statusCode)).toEqual([200, 200]);
    expect(replies[0]!.json().purchaseId).toBe(replies[1]!.json().purchaseId);
    const id = replies[0]!.json().purchaseId;
    expect([...sessions.values()].filter((s) => s.metadata.academy_offer_purchase === id)).toHaveLength(1);
    const mine = (await call("GET", "/v1/me/course-offers", buyer.token))
      .json()
      .purchases.find((p: any) => p.id === id);
    expect(mine.checkoutUrl).toContain("checkout.stripe.test");
    expect(await access()).toBe(false);
    const req = requests.find((x) => x.form.get("metadata[academy_offer_purchase]") === id)!;
    expect(req.version).toBe("2024-06-20");
    expect(req.form.get("mode")).toBe("payment");
    expect(req.form.get("line_items[0][price_data][unit_amount]")).toBe("1900");
    expect((await call("PUT", `/v1/admin/course-offers/${offer.id}`, owner.token, { amountCents: 1 })).statusCode).toBe(
      404,
    );
  });
  it("only canonical payment confirmation grants both courses and replay does not duplicate payments", async () => {
    // Digital content: the buyer waives the right of withdrawal first (ADR 0254).
    const unwaived = await createOffer();
    expect((await call("POST", `/v1/course-offers/${unwaived.id}/checkout`, buyer.token, {})).json().error).toBe(
      "waiver_required",
    );
    // Two separate statements where the organisation asks for them, as with no seat given (ADR 0285).
    expect(
      (await call("POST", `/v1/course-offers/${unwaived.id}/checkout`, buyer.token, { waiver: true })).json().error,
    ).toBe("waiver_required");
    const p = await checkout(await createOffer());
    expect(p.session.form["custom_text[submit][message]"]).toContain("right of withdrawal");
    expect((await hook("checkout.session.completed", { id: p.session.id, payment_status: "paid" })).statusCode).toBe(
      200,
    );
    expect(await access()).toBe(false);
    paid(p);
    const result = await Promise.all([
      hook("checkout.session.completed", { id: p.session.id }),
      hook("checkout.session.async_payment_succeeded", { id: p.session.id }),
    ]);
    expect(result.map((x) => x.statusCode)).toEqual([200, 200]);
    expect(await access()).toBe(true);
    expect(await access(courses[1])).toBe(true);
    expect((await view(p)).payments).toHaveLength(1);
    // Confirmed once, with the waiver, though both events saw it active.
    const mailer = ctx.services.mailer as MemoryMailer;
    await vi.waitFor(() =>
      expect(
        mailer.sent.filter((m) => m.to === buyer.user.email && m.subject === `Your purchase: ${p.offer.title}`),
      ).toHaveLength(1),
    );
    // Both statements, word for word (ADR 0285).
    expect(mailer.last(buyer.user.email)!.text).toContain("you gave these two statements:");
    expect(mailer.last(buyer.user.email)!.text).toContain(
      "I acknowledge that I will lose my right of withdrawal once supply of the digital content begins.",
    );
    const [waived] = await ctx.services.sql<
      { waiverAt: Date | null; waiverTwoStep: boolean; confirmedAt: Date | null }[]
    >`select waiver_at,waiver_two_step,confirmed_at from course_offer_purchases where id=${p.id}`;
    expect(waived!.waiverTwoStep).toBe(true);
    expect(waived!.waiverAt).toBeInstanceOf(Date);
    expect(waived!.confirmedAt).toBeInstanceOf(Date);
    expect(
      (await call("PUT", `/v1/admin/course-offers/${p.offer.id}/status`, owner.token, { status: "archived" }))
        .statusCode,
    ).toBe(200);
    expect(await access()).toBe(true);
    expect(
      (
        await call("POST", `/v1/course-offers/${p.offer.id}/checkout`, buyer.token, {
          waiver: true,
          waiverAcknowledged: true,
        })
      ).statusCode,
    ).toBe(404);
    // Clean this grant for the following independent-access assertions.
    p.session.payment_intent.latest_charge.refunded = true;
    expect((await hook("charge.refunded", { payment_intent: p.session.payment_intent.id })).statusCode).toBe(200);
    expect(await access()).toBe(false);
  });
  it("validates signatures and cannot apply a genuine event from another tenant", async () => {
    const p = await checkout(await createOffer());
    paid(p);
    expect(
      (await hook("checkout.session.completed", { id: p.session.id }, owner.user.tenantId, "whsec_wrong")).statusCode,
    ).toBe(400);
    expect((await hook("checkout.session.completed", { id: p.session.id }, other.user.tenantId)).statusCode).toBe(200);
    expect(await access()).toBe(false);
    expect((await call("POST", `/v1/me/course-offers/${p.id}/refresh`, other.token)).statusCode).toBe(404);
    expect((await call("GET", "/v1/admin/course-offers", other.token)).json().purchases).toHaveLength(0);
  });
  it("a full refund removes exactly its own grants, preserving assigned access", async () => {
    const p = await checkout(await createOffer());
    const state = paid(p);
    await hook("checkout.session.completed", { id: p.session.id });
    await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx`insert into course_enrollments (tenant_id,course_id,user_id,source)
      values (${owner.user.tenantId},${courses[0]!},${buyer.user.id},'assigned')`,
    );
    state.pi.latest_charge.refunded = true;
    expect((await hook("charge.refunded", { payment_intent: state.pi.id, refunded: false })).statusCode).toBe(200);
    expect(await access()).toBe(true);
    expect(await access(courses[1])).toBe(false);
    expect((await view(p)).status).toBe("refunded");
    await ctx.services
      .sql`delete from course_enrollments where course_id = ${courses[0]!} and user_id = ${buyer.user.id}`;
  });
  it("monthly subscriptions grant only the invoice's paid period, with at-period-end cancellation and billing portal", async () => {
    const p = await checkout(await createOffer("month")),
      state = paid(p);
    const req = requests.find((x) => x.form.get("metadata[academy_offer_purchase]") === p.id)!;
    expect(req.form.get("subscription_data[metadata][academy_offer_purchase]")).toBe(p.id);
    expect(req.form.get("line_items[0][price_data][recurring][interval]")).toBe("month");
    const initial = await hook("checkout.session.completed", { id: p.session.id });
    expect(initial.statusCode, initial.body).toBe(200);
    expect(await access()).toBe(true);
    const cancel = await call("POST", `/v1/me/course-offers/${p.id}/cancel`, buyer.token);
    expect(cancel.statusCode, cancel.body).toBe(200);
    expect((await view(p)).cancelAtPeriodEnd).toBe(true);
    expect(await access()).toBe(true);
    const portal = await call("POST", `/v1/me/course-offers/${p.id}/billing`, buyer.token);
    expect(portal.statusCode, portal.body).toBe(200);
    expect(portal.json().url).toContain("billing.stripe.test");
    state.sub.status = "canceled";
    expect((await hook("customer.subscription.deleted", { id: state.sub.id })).statusCode).toBe(200);
    // Delayed active event cannot restore a canceled subscription.
    expect((await hook("customer.subscription.updated", { id: state.sub.id, status: "active" })).statusCode).toBe(200);
    expect(await access()).toBe(false);
  });
  it("an unpaid renewal cannot extend access; a later paid invoice restores access and older refunds do not revoke the new period", async () => {
    const p = await checkout(await createOffer("year")),
      now = Math.floor(Date.now() / 1000);
    const old = paid(p, now - 7200, now - 3600);
    await hook("checkout.session.completed", { id: p.session.id });
    expect(await access()).toBe(false);
    const renew = paid(p, now - 60, now + 3600);
    renew.invoice.status = "open";
    renew.sub.status = "past_due";
    await hook("invoice.payment_failed", { id: renew.invoice.id, subscription: renew.sub.id });
    expect(await access()).toBe(false);
    renew.invoice.status = "paid";
    renew.sub.status = "active";
    const result = await hook("invoice.paid", { id: renew.invoice.id, subscription: renew.sub.id });
    expect(result.statusCode, result.body).toBe(200);
    expect(await access()).toBe(true);
    old.pi.latest_charge.refunded = true;
    expect((await hook("charge.refunded", { payment_intent: old.pi.id })).statusCode).toBe(200);
    expect(await access()).toBe(true);
    renew.pi.latest_charge.refunded = true;
    await hook("charge.refunded", { payment_intent: renew.pi.id });
    expect(await access()).toBe(false);
  });
});
