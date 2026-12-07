/**
 * Shared by the Stripe pinning tests of commerce/offers.ts (offers-pin-stripe-*.test.ts and offers-pin-events):
 * the course-offers tests' Stripe double behind a recorder that keeps every call in order (method, path, form,
 * idempotency key) and lets a test answer a call itself; an organisation selling two courses with its own Stripe,
 * offers, purchases started through the real checkout route, and a paid state for them.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { AuthResponse, CourseOffer } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

/** The webhook secret every organisation of the pins saves. */
export const WHSEC = "whsec_offerspinsecret";

/** One request the code sent to Stripe: method, path after /v1/, form (or query) and idempotency key. */
export interface StripeCall {
  method: string;
  path: string;
  form: Record<string, string>;
  key: string | null;
}
/** A test's own answer to a call (status and body); undefined lets the double answer. */
export type Intercept = (c: StripeCall) => [number, unknown] | undefined;

/** "METHOD path" of a call, the form the pins compare call orders in. */
export const line = (c: StripeCall) => `${c.method} ${c.path}`;

/** The double's objects (Checkout sessions, subscriptions, payment intents) and every call in order. */
export function stripeDouble() {
  const sessions = new Map<string, any>(),
    subscriptions = new Map<string, any>(),
    intents = new Map<string, any>(),
    idempotency = new Map<string, any>(),
    calls: StripeCall[] = [];
  let intercept: Intercept | null = null;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const [pathname = "", query = ""] = req.url!.split("?");
      const method = req.method!;
      const f = new URLSearchParams(method === "GET" || method === "DELETE" ? query : body);
      const send = (status: number, value: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
      const path = pathname.replace(/^\/v1\//, "");
      const keyHeader = req.headers["idempotency-key"];
      const c: StripeCall = {
        method,
        path,
        form: Object.fromEntries(f),
        key: typeof keyHeader === "string" ? keyHeader : null,
      };
      if (path === "account")
        return send(200, { id: "acct_offerspin", settings: { dashboard: { display_name: "Offers" } } });
      calls.push(c);
      const given = intercept?.(c);
      if (given) return send(given[0], given[1]);
      if (method === "POST" && path === "checkout/sessions") {
        if (idempotency.has(c.key ?? "")) return send(200, idempotency.get(c.key ?? ""));
        const id = "cs_" + randomUUID(),
          purchase = f.get("metadata[academy_offer_purchase]")!;
        const s = {
          id,
          url: `https://checkout.stripe.test/${id}`,
          mode: f.get("mode"),
          status: "open",
          payment_status: "unpaid",
          metadata: { academy_offer_purchase: purchase, tenant_id: f.get("metadata[tenant_id]") },
          customer: "cus_" + purchase,
          amount_total: Number(f.get("line_items[0][price_data][unit_amount]")),
          currency: f.get("line_items[0][price_data][currency]"),
        };
        sessions.set(id, s);
        idempotency.set(c.key ?? "", s);
        return send(200, s);
      }
      if (path.startsWith("checkout/sessions/")) {
        const s = sessions.get(path.split("/")[2]!);
        if (!s) return send(404, { error: { message: "missing" } });
        if (path.endsWith("/expire")) s.status = "expired";
        return send(200, s);
      }
      if (path.startsWith("subscriptions/")) {
        const s = subscriptions.get(path.split("/")[1]!);
        if (!s) return send(404, { error: { message: "missing" } });
        if (method === "DELETE") s.status = "canceled";
        else if (method === "POST") s.cancel_at_period_end = f.get("cancel_at_period_end") === "true";
        return send(200, s);
      }
      if (path.startsWith("payment_intents/")) return send(200, intents.get(path.split("/")[1]!));
      if (path === "billing_portal/configurations") return send(200, { id: "bpc_offerspin" });
      if (path === "billing_portal/sessions") return send(200, { id: "bps_1", url: "https://billing.stripe.test/s" });
      send(404, { error: { message: "unhandled" } });
    });
  });
  return {
    server,
    sessions,
    subscriptions,
    intents,
    calls,
    /** Where the next step's calls start. */
    mark: () => calls.length,
    /** The calls since `from` as "METHOD path". */
    trail: (from: number) => calls.slice(from).map(line),
    /** Sets the test's own answers (null: the double answers everything again). */
    answerWith(i: Intercept | null) {
      intercept = i;
    },
  };
}

/** The double as the pins use it. */
export type StripeDouble = ReturnType<typeof stripeDouble>;

/** An organisation selling two published courses with its own Stripe, and a buyer of its own. */
export interface StripeShop {
  ctx: TestContext;
  owner: AuthResponse & { slug: string };
  courses: string[];
  call: (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token?: string, payload?: object) => any;
  student: () => Promise<AuthResponse>;
}

/** The test app on the double, with the shop set up; close `ctx` and the double's server after the file. */
export async function stripeShop(double: StripeDouble): Promise<StripeShop> {
  await new Promise<void>((r) => double.server.listen(0, "127.0.0.1", r));
  const ctx = await createTestApp({
    ...loadConfig(),
    logLevel: "silent",
    stripeApiUrl: `http://127.0.0.1:${(double.server.address() as AddressInfo).port}`,
    webUrl: "https://academy.example.test",
  });
  const call: StripeShop["call"] = (method, url, token, payload) =>
    ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const configured = await call("PUT", "/v1/admin/payments", owner.token, {
    secretKey: "sk_test_offerspinabcdefghijkl",
    webhookSecret: WHSEC,
    automaticTax: false,
    invoices: true,
    smallBusiness: false,
  });
  expect(configured.statusCode, configured.body).toBe(200);
  const courses: string[] = [];
  for (const title of ["Pin first", "Pin second"]) {
    const { course } = await draftCourse(ctx.app, owner.token, title);
    expect((await call("POST", `/v1/courses/${course.id}/publish`, owner.token)).statusCode).toBe(200);
    const listed = await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, {
      listedPublicly: true,
      priceCents: 4900,
    });
    expect(listed.statusCode, listed.body).toBe(200);
    courses.push(course.id);
  }
  return { ctx, owner, courses, call, student: () => addUser(ctx.app, owner, "student") };
}

/** A published offer of the shop's two courses at 19 €, once or per month or year. */
export async function createOffer(shop: StripeShop, interval: "once" | "month" | "year" = "once") {
  const made = await shop.call("POST", "/v1/admin/course-offers", shop.owner.token, {
    title: `Pin offer ${randomUUID()}`,
    summary: "Two courses",
    courseIds: shop.courses,
    amountCents: 1900,
    currency: "eur",
    interval,
  });
  expect(made.statusCode, made.body).toBe(201);
  const offer = made.json().offer as CourseOffer;
  const published = await shop.call("PUT", `/v1/admin/course-offers/${offer.id}/status`, shop.owner.token, {
    status: "published",
  });
  expect(published.statusCode, published.body).toBe(200);
  return offer;
}

/** A purchase started through the checkout route by a new student: its id, its Checkout in the double, the buyer. */
export async function startPurchase(shop: StripeShop, double: StripeDouble, offer: CourseOffer) {
  const buyer = await shop.student();
  const response = await shop.call("POST", `/v1/course-offers/${offer.id}/checkout`, buyer.token, {
    waiver: true,
    waiverAcknowledged: true,
  });
  expect(response.statusCode, response.body).toBe(200);
  const id = response.json().purchaseId as string;
  const session = [...double.sessions.values()].find((s) => s.metadata.academy_offer_purchase === id)!;
  return { id, session, offer, buyer };
}

/** A started purchase. */
export type Started = Awaited<ReturnType<typeof startPurchase>>;

/** Unix seconds of a moment, as Stripe gives them. */
export const unix = (ms: number) => Math.floor(ms / 1000);

/**
 * Pays a purchase in the double: its Checkout complete and paid; once, the payment intent and invoice on the
 * session; recurring, an active subscription whose latest invoice pays the period `from`..`until` (Unix seconds).
 */
export function pay(double: StripeDouble, p: Started, from: number, until: number) {
  const s = p.session;
  const pi = {
    id: "pi_" + randomUUID(),
    status: "succeeded",
    latest_charge: { id: "ch_" + randomUUID(), refunded: false, receipt_url: "https://pay.stripe.test/receipt" },
  };
  double.intents.set(pi.id, pi);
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
    return { pi, invoice, sub: undefined as any };
  }
  s.subscription = subId;
  const sub = double.subscriptions.get(subId) ?? { id: subId, metadata: s.metadata, customer: s.customer };
  Object.assign(sub, { status: "active", cancel_at_period_end: false, latest_invoice: invoice });
  double.subscriptions.set(subId, sub);
  return { pi, invoice, sub };
}

/** A purchase row as stored, with the columns the pins compare. */
export async function purchaseRow(ctx: TestContext, id: string) {
  const [row] = await ctx.services.sql<Record<string, any>[]>`
    select status, subscription_id, customer_id, subscription_status, cancel_at_period_end, access_until,
      checkout_id, checkout_url, checkout_request, cancel_requested, sync_error
    from course_offer_purchases where id = ${id}`;
  return row!;
}

/** The purchase's stored payments, oldest first. */
export const paymentRows = (ctx: TestContext, id: string) => ctx.services.sql<Record<string, any>[]>`
  select provider_id, payment_intent_id, amount_cents, currency, period_start, period_end, paid_at, refunded, document_url
  from course_offer_payments where purchase_id = ${id} order by paid_at, provider_id`;

/** The reconciliation audit entries of a purchase, in order. */
export const auditRows = (ctx: TestContext, tenantId: string, id: string) => ctx.services.sql<
  { actorId: string | null; details: Record<string, unknown> }[]
>`select actor_id, details from audit_log where tenant_id = ${tenantId} and action = 'course_offer.reconciled'
    and target = ${`course-offer-purchase:${id}`} order by seq`;
