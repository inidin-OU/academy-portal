// The Premium subscription tests' fixtures (ADR 0087, 0222): a Stripe double for Premium's Checkout,
// subscriptions, schedules, refunds and coupons, signed-in learners, the console's writes (price and terms,
// vouchers), requests and webhooks. Its own module to keep premium-subscriptions.test.ts small.
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { type AuthResponse } from "@academy/contracts";
import { signWebhook } from "../src/payments/stripe.js";
import { bearer, operatorSession, uniqueSlug, type TestContext } from "./helpers.js";

/** The Stripe webhook secret of the tests' app. */
export const SECRET = "whsec_premium_test";
/** A Stripe object as the double keeps it. */
export type Obj = Record<string, any>;
/** The address the tests' requests come from. */
export const IP = "198.51.100.71";
/** The Checkout Session's id at the end of its address. */
export const sessionOf = (url: string) => url.split("/").pop()!;
/** Premium's terms, as the admin console publishes them. */
export const TERMS = "https://academy.example.test/premium-terms";

/**
 * The test file's Premium fixtures, fresh for the file: the Stripe double's state and the double itself
 * (fakeStripe(), listened to in the file's beforeAll), completing a Checkout, requests, webhooks, learners,
 * Premium's settings and vouchers. `ctx` gives the file's app once its beforeAll made it.
 */
export function premiumFixtures(ctx: () => TestContext) {
  const sessions = new Map<string, Obj>(),
    subs = new Map<string, Obj>(),
    byKey = new Map<string, string>(),
    schedules = new Map<string, Obj>();
  const refunds: Obj[] = [],
    coupons: Obj[] = [];
  let n = 0;
  // Stripe's ids are unique columns (checkout_id, subscription_id): this file's ids never meet another file's that
  // ran before it on the same worker's database.
  const run = randomBytes(3).toString("hex");

  /** A Stripe double for subscription Checkout, subscriptions and the portal. */
  function fakeStripe(): Server {
    return createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const json = (status: number, data: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(data));
        };
        const f = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const url = req.url!.split("?")[0]!;
        if (url === "/v1/account") return json(200, { id: "acct_platform" });
        if (url === "/v1/checkout/sessions" && req.method === "POST") {
          const key = String(req.headers["idempotency-key"] ?? "");
          if (key && byKey.has(key)) return json(200, sessions.get(byKey.get(key)!));
          const id = `cs_premium_${run}_${++n}`;
          const s = {
            id,
            object: "checkout.session",
            url: `https://checkout.stripe.test/${id}`,
            status: "open",
            mode: f.get("mode"),
            metadata: {
              academy_premium: f.get("metadata[academy_premium]"),
              account_id: f.get("metadata[account_id]"),
            },
            customer: null,
            subscription: null,
            form: Object.fromEntries(f),
          };
          sessions.set(id, s);
          if (key) byKey.set(key, id);
          return json(200, s);
        }
        let m = /^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(url);
        if (m) {
          const s = sessions.get(decodeURIComponent(m[1]!));
          if (!s) return json(404, { error: { message: "no such session" } });
          if (m[2] && s.status === "open") s.status = "expired";
          return json(200, s);
        }
        m = /^\/v1\/subscriptions\/([^/]+)$/.exec(url);
        if (m) {
          const sub = subs.get(decodeURIComponent(m[1]!));
          if (!sub) return json(404, { error: { message: "no such subscription" } });
          if (req.method === "DELETE") sub.status = "canceled";
          if (req.method === "POST" && f.has("discounts[0][coupon]"))
            sub.discounts = [`di_${f.get("discounts[0][coupon]")}`];
          if (req.method === "POST" && f.has("cancel_at_period_end")) {
            sub.cancel_at_period_end = f.get("cancel_at_period_end") === "true";
            sub.cancel_at = sub.cancel_at_period_end ? sub.current_period_end : null;
          }
          return json(200, sub);
        }
        if (url === "/v1/subscription_schedules" && req.method === "POST") {
          const sub = subs.get(f.get("from_subscription")!)!,
            id = `sub_sched_${run}_${++n}`;
          const sch = {
            id,
            subscription: sub.id,
            phases: [
              {
                start_date: sub.current_period_start ?? 1,
                end_date: sub.current_period_end,
                items: [{ price: sub.items.data[0].price.id, quantity: 1 }],
              },
            ],
            form: {},
          };
          schedules.set(id, sch);
          sub.schedule = id;
          return json(200, sch);
        }
        m = /^\/v1\/subscription_schedules\/([^/]+)(\/release)?$/.exec(url);
        if (m) {
          const sch = schedules.get(m[1]!)!;
          if (m[2]) {
            sch.released = true;
            subs.get(sch.subscription)!.schedule = null;
          } else sch.form = Object.fromEntries(f);
          return json(200, sch);
        }
        if (url === "/v1/coupons" && req.method === "POST") {
          const c = { id: `coupon_${run}_${++n}`, form: Object.fromEntries(f) };
          coupons.push(c);
          return json(200, c);
        }
        if (url === "/v1/refunds") {
          refunds.push(Object.fromEntries(f));
          return json(200, { id: `re_${run}_${++n}` });
        }
        if (url === "/v1/billing_portal/configurations") return json(200, { id: "bpc_premium" });
        if (url === "/v1/billing_portal/sessions")
          return json(200, { id: "bps_premium", url: "https://billing.stripe.test/session" });
        json(404, { error: { message: `not here: ${url}` } });
      });
    });
  }

  /** The learner finishes paying on Stripe's page: a subscription appears (trialing when the Checkout had a trial). */
  function complete(sessionId: string): string {
    const s = sessions.get(sessionId)!,
      id = `sub_premium_${run}_${++n}`,
      trial = !!s.form["subscription_data[trial_end]"];
    const now = Math.floor(Date.now() / 1000);
    subs.set(id, {
      id,
      object: "subscription",
      status: trial ? "trialing" : "active",
      customer: `cus_${run}_${n}`,
      cancel_at_period_end: false,
      cancel_at: null,
      metadata: {
        academy_premium: s.form["subscription_data[metadata][academy_premium]"],
        account_id: s.form["subscription_data[metadata][account_id]"],
      },
      current_period_start: now,
      current_period_end: trial ? Number(s.form["subscription_data[trial_end]"]) : now + 30 * 86400,
      trial_end: trial ? Number(s.form["subscription_data[trial_end]"]) : null,
      start_date: now,
      schedule: null,
      latest_invoice: trial
        ? { id: `in_${run}_${n}`, amount_paid: 0, payment_intent: null }
        : {
            id: `in_${run}_${n}`,
            amount_paid: Number(s.form["line_items[0][price_data][unit_amount]"]),
            payment_intent: `pi_${run}_${n}`,
          },
      items: {
        data: [
          {
            price: {
              id: `price_${run}_${n}`,
              product: `prod_${run}_${n}`,
              unit_amount: Number(s.form["line_items[0][price_data][unit_amount]"]),
              currency: s.form["line_items[0][price_data][currency]"],
              recurring: { interval: s.form["line_items[0][price_data][recurring][interval]"] },
            },
          },
        ],
      },
    });
    Object.assign(s, { status: "complete", customer: `cus_${run}_${n}`, subscription: id });
    return id;
  }

  const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: Record<string, unknown>) =>
    ctx().app.inject({
      method,
      url,
      headers: bearer(u.token),
      remoteAddress: IP,
      ...(payload === undefined ? {} : { payload }),
    });
  const hook = (type: string, object: Obj, secret = SECRET) => {
    const payload = JSON.stringify({ id: `evt_${run}_${++n}`, type, data: { object } });
    return ctx().app.inject({
      method: "POST",
      url: "/v1/payments/stripe/webhook",
      headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, secret) },
      payload,
    });
  };
  const learner = async () => {
    const email = uniqueSlug("prem") + "@premium.test";
    const s = await operatorSession(ctx(), email, IP);
    return {
      ...s,
      accountId: (await ctx().services.sql<{ id: string }[]>`select id from accounts where email = ${email}`)[0]!.id,
    };
  };
  /** Premium's price and terms as the admin console saves them (ADR 0087): the premium_settings row. */
  const setPremium = (p: {
    monthCents: number;
    yearCents: number | null;
    trialDays: number;
    termsUrl: string | null;
  }) =>
    ctx().services
      .sql`update premium_settings set month_cents = ${p.monthCents}, year_cents = ${p.yearCents}, trial_days = ${p.trialDays}, terms_url = ${p.termsUrl}, updated_at = now()`;
  /** A platform voucher as the admin console makes it (ADR 0222): one for a learner is redeemed once. */
  async function voucher(v: {
    code?: string;
    percentOff?: number;
    amountOffCents?: number;
    currency?: string;
    appliesTo?: string;
    accountId?: string;
    duration?: "once" | "months";
    durationMonths?: number;
    validUntil?: Date;
    maxRedemptions?: number;
  }) {
    const code = v.code ?? `T-${randomBytes(5).toString("hex").toUpperCase()}`;
    const [row] = await ctx().services.sql<{ id: string }[]>`
      insert into platform_vouchers (code, percent_off, amount_off_cents, currency, applies_to, account_id, duration, duration_months, valid_until, max_redemptions)
      values (${code}, ${v.percentOff ?? null}, ${v.amountOffCents ?? null}, ${v.currency ?? null}, ${v.appliesTo ?? "all"}, ${v.accountId ?? null},
        ${v.duration ?? "once"}, ${v.durationMonths ?? null}, ${v.validUntil ?? null}, ${v.maxRedemptions ?? (v.accountId ? 1 : null)}) returning id`;
    return { id: row!.id, code };
  }
  return {
    sessions,
    subs,
    byKey,
    schedules,
    refunds,
    coupons,
    fakeStripe,
    complete,
    call,
    hook,
    learner,
    setPremium,
    voucher,
  };
}
