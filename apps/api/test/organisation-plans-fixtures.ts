// The organisation plan tests' shared fixtures (ADR 0096, 0222, 0415, 0419): a Stripe double for subscription
// Checkout, subscriptions, schedules, invoices and coupons, the admin console's writes (plans, vouchers) and
// requests and webhooks. organisation-plans*.test.ts are one topic in two files (each builds its own app).
import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { signWebhook } from "../src/payments/stripe.js";
import { bearer, type TestContext } from "./helpers.js";

/** The Stripe webhook secret of the tests' app. */
export const SECRET = "whsec_org_plans";
/** A Stripe object as the double keeps it. */
export type Obj = Record<string, any>;
/**
 * The double's id counter, one for both test files: ids it makes (Checkout Sessions, subscriptions) are
 * unique in the database the files share in a worker. Tests read it (a lab node's name).
 */
export let n = 0;

/** A pricing plan's row as the admin console saves it. */
export interface PlanRow {
  key: string;
  published: boolean;
  learners: number;
  quotas: Obj;
}
/** The address the tests' requests come from. */
export const IP = "198.51.100.95";
/** The Checkout Session's id at the end of its address. */
export const sessionOf = (url: string) => url.split("/").pop()!;

/**
 * One test file's plan fixtures, fresh for the file: the Stripe double's state and the double itself
 * (fakeStripe(), listened to in the file's beforeAll), completing a Checkout, the next term, requests,
 * webhooks, the plans and vouchers. `ctx` and `original` give the file's app and the seeded plans once its
 * beforeAll read them; the counter starts at `start` at least, so each file's ids stay apart also when the
 * files run in fresh modules each (API_TEST_ISOLATE=1).
 */
export function planFixtures(ctx: () => TestContext, original: () => PlanRow[], start = 0) {
  n = Math.max(n, start);
  const deletedItems: Obj[] = [];
  const invoices = new Map<string, Obj>(),
    declined = new Set<string>();
  const sessions = new Map<string, Obj>(),
    subs = new Map<string, Obj>(),
    coupons: Obj[] = [],
    products = new Map<string, Obj>(),
    schedules = new Map<string, Obj>();

  /** Stripe double: subscription Checkout, subscriptions with item updates, the portal. */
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
          const id = `cs_org_${++n}`;
          const s = {
            id,
            url: `https://checkout.stripe.test/${id}`,
            status: "open",
            mode: f.get("mode"),
            metadata: { academy_org_plan: f.get("metadata[academy_org_plan]") },
            customer: null,
            subscription: null,
            form: Object.fromEntries(f),
          };
          sessions.set(id, s);
          return json(200, s);
        }
        // A Checkout's lines (ADR 0419): what an add-on booked with the plan is checked against.
        let m = /^\/v1\/checkout\/sessions\/([^/]+)\/line_items$/.exec(url);
        if (m) {
          const form = sessions.get(m[1]!)!.form as Record<string, string>;
          const data: Obj[] = [];
          for (let i = 0; form[`line_items[${i}][quantity]`]; i++) {
            const q = Number(form[`line_items[${i}][quantity]`]),
              unit = Number(form[`line_items[${i}][price_data][unit_amount]`]);
            data.push({
              quantity: q,
              amount_subtotal: q * unit,
              currency: form[`line_items[${i}][price_data][currency]`],
              price: { product: form[`line_items[${i}][price_data][product]`] },
            });
          }
          return json(200, { object: "list", data });
        }
        m = /^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(url);
        if (m) {
          const s = sessions.get(m[1]!)!;
          if (m[2] && s.status === "open") s.status = "expired";
          return json(200, s);
        }
        m = /^\/v1\/subscriptions\/([^/]+)$/.exec(url);
        if (m) {
          const sub = subs.get(m[1]!)!;
          if (req.method === "POST") {
            if (f.has("discounts[0][coupon]")) sub.discounts = [`di_${f.get("discounts[0][coupon]")}`];
            if (f.has("cancel_at_period_end")) {
              sub.cancel_at_period_end = f.get("cancel_at_period_end") === "true";
              sub.cancel_at = sub.cancel_at_period_end ? sub.current_period_end : null;
            }
            if (f.has("items[0][quantity]") || f.has("items[0][deleted]")) {
              const named = new Set<string>();
              for (let i = 0; f.has(`items[${i}][quantity]`) || f.has(`items[${i}][deleted]`); i++)
                if (f.get(`items[${i}][id]`)) named.add(f.get(`items[${i}][id]`)!);
              const next: Obj[] = sub.items.data.filter((it: Obj) => !named.has(it.id));
              for (let i = 0; f.has(`items[${i}][quantity]`) || f.has(`items[${i}][deleted]`); i++) {
                if (f.get(`items[${i}][deleted]`) === "true") continue;
                // Like Stripe: an item's price may not name an inactive product (Checkout's own products are inactive).
                const named = f.get(`items[${i}][price_data][product]`);
                if (!named || products.get(named)?.active !== true)
                  return json(400, {
                    error: { type: "invalid_request_error", message: `The product ${named} is marked as inactive` },
                  });
                next.push({
                  id: f.get(`items[${i}][id]`) ?? `si_${++n}`,
                  quantity: Number(f.get(`items[${i}][quantity]`)),
                  price: {
                    unit_amount: Number(f.get(`items[${i}][price_data][unit_amount]`)),
                    currency: f.get(`items[${i}][price_data][currency]`),
                    product: f.get(`items[${i}][price_data][product]`),
                    recurring: { interval: f.get(`items[${i}][price_data][recurring][interval]`) },
                  },
                  metadata: f.get(`items[${i}][metadata][academy_addon_item]`)
                    ? { academy_addon_item: f.get(`items[${i}][metadata][academy_addon_item]`) }
                    : {},
                });
              }
              sub.items.data = next;
              sub.lastUpdate = Object.fromEntries(f);
            }
          }
          return json(200, sub);
        }
        // Subscription items (ADR 0415): an add-on's item comes and goes on its own.
        if (url === "/v1/subscription_items" && req.method === "POST") {
          const sub = subs.get(f.get("subscription")!)!;
          const product = f.get("price_data[product]")!;
          if (products.get(product)?.active !== true)
            return json(400, {
              error: { type: "invalid_request_error", message: `The product ${product} is marked as inactive` },
            });
          const item = {
            id: `si_${++n}`,
            quantity: Number(f.get("quantity")),
            price: {
              unit_amount: Number(f.get("price_data[unit_amount]")),
              currency: f.get("price_data[currency]"),
              product,
              recurring: { interval: f.get("price_data[recurring][interval]") },
            },
            metadata: { academy_addon_item: f.get("metadata[academy_addon_item]") },
            form: Object.fromEntries(f),
          };
          sub.items.data.push(item);
          return json(200, item);
        }
        const si = /^\/v1\/subscription_items\/([^/]+)$/.exec(url);
        if (si && req.method === "DELETE") {
          for (const sub of subs.values()) sub.items.data = sub.items.data.filter((it: Obj) => it.id !== si[1]);
          deletedItems.push({
            id: si[1],
            query: new URLSearchParams(req.url!.split("?")[1] ?? "").get("proration_behavior"),
          });
          return json(200, { id: si[1], deleted: true });
        }
        // Subscription schedules (ADR 0412): a smaller plan waits for the end of the term.
        if (url === "/v1/subscription_schedules" && req.method === "POST") {
          const sub = subs.get(f.get("from_subscription")!)!;
          if (sub.schedule)
            return json(400, { error: { type: "invalid_request_error", message: "already has a schedule" } });
          const s = {
            id: `sub_sched_${++n}`,
            subscription: sub.id,
            status: "active",
            phases: [
              {
                start_date: sub.start_date,
                end_date: sub.current_period_end,
                items: sub.items.data.map((i: Obj) => ({ price: `price_${i.id}`, quantity: i.quantity })),
                discounts: (sub.discounts ?? []).map((d: string) => ({ discount: d })),
              },
            ],
          };
          schedules.set(s.id, s);
          sub.schedule = s.id;
          return json(200, s);
        }
        m = /^\/v1\/subscription_schedules\/([^/]+)(\/release)?$/.exec(url);
        if (m && req.method === "POST") {
          const s = schedules.get(m[1]!)!;
          if (m[2]) {
            s.status = "released";
            subs.get(s.subscription)!.schedule = null;
          } else s.form = Object.fromEntries(f);
          return json(200, s);
        }
        if (url === "/v1/products" && req.method === "POST") {
          const p = { id: f.get("id")!, name: f.get("name"), active: true };
          if (products.has(p.id))
            return json(400, { error: { type: "invalid_request_error", message: "already exists" } });
          products.set(p.id, p);
          return json(200, p);
        }
        m = /^\/v1\/products\/([^/]+)$/.exec(url);
        if (m) {
          const p = products.get(decodeURIComponent(m[1]!));
          if (!p) return json(404, { error: { type: "invalid_request_error", code: "resource_missing" } });
          if (req.method === "POST") {
            if (f.has("active")) p.active = f.get("active") === "true";
            if (f.has("name")) p.name = f.get("name");
          }
          return json(200, p);
        }
        // Invoices of their own: the surcharge for a bigger plan for the rest of a paid year.
        if (url === "/v1/invoices" && req.method === "POST") {
          const i = { id: `in_${++n}`, status: "draft", form: Object.fromEntries(f), lines: [] as Obj[] };
          invoices.set(i.id, i);
          return json(200, i);
        }
        if (url === "/v1/invoiceitems" && req.method === "POST") {
          const it = { id: `ii_${++n}`, form: Object.fromEntries(f) };
          invoices.get(f.get("invoice")!)!.lines.push(it);
          return json(200, it);
        }
        m = /^\/v1\/invoices\/([^/]+)\/(finalize|pay|void)$/.exec(url);
        if (m && req.method === "POST") {
          const i = invoices.get(m[1]!)!;
          if (m[2] === "finalize") i.status = "open";
          else if (m[2] === "void") i.status = "void";
          else if (declined.has(i.form.customer))
            return json(402, {
              error: { type: "card_error", code: "card_declined", message: "Your card was declined." },
            });
          else i.status = "paid";
          return json(200, i);
        }
        if (url === "/v1/coupons" && req.method === "POST") {
          const c = { id: `coupon_${++n}`, form: Object.fromEntries(f) };
          coupons.push(c);
          return json(200, c);
        }
        if (url === "/v1/billing_portal/configurations") return json(200, { id: "bpc_org" });
        if (url === "/v1/billing_portal/sessions")
          return json(200, { id: "bps_org", url: "https://billing.stripe.test/org" });
        json(404, { error: { message: `not here: ${url}` } });
      });
    });
  }
  /** The term ends: the schedule's second phase becomes the subscription's items, and the schedule is released. */
  function nextTerm(subId: string) {
    const sub = subs.get(subId)!,
      s = schedules.get(sub.schedule)!,
      f = s.form as Record<string, string>;
    const items: Obj[] = [];
    for (let i = 0; f[`phases[1][items][${i}][quantity]`]; i++) {
      items.push({
        id: `si_${++n}`,
        quantity: Number(f[`phases[1][items][${i}][quantity]`]),
        price: {
          unit_amount: Number(f[`phases[1][items][${i}][price_data][unit_amount]`]),
          currency: f[`phases[1][items][${i}][price_data][currency]`],
          product: f[`phases[1][items][${i}][price_data][product]`],
          recurring: { interval: f[`phases[1][items][${i}][price_data][recurring][interval]`] },
        },
        metadata: f[`phases[1][items][${i}][metadata][academy_addon_item]`]
          ? { academy_addon_item: f[`phases[1][items][${i}][metadata][academy_addon_item]`] }
          : {},
      });
    }
    sub.items.data = items;
    sub.schedule = null;
    s.status = "released";
  }
  function complete(sessionId: string): string {
    const s = sessions.get(sessionId)!,
      id = `sub_org_${++n}`,
      now = Math.floor(Date.now() / 1000);
    const items: Obj[] = [];
    for (let i = 0; s.form[`line_items[${i}][quantity]`]; i++) {
      // Lines paid once go on the first invoice only, not on the subscription (as with Stripe).
      if (!s.form[`line_items[${i}][price_data][recurring][interval]`]) continue;
      items.push({
        id: `si_${++n}`,
        quantity: Number(s.form[`line_items[${i}][quantity]`]),
        price: {
          unit_amount: Number(s.form[`line_items[${i}][price_data][unit_amount]`]),
          currency: s.form[`line_items[${i}][price_data][currency]`],
          product: `prod_${i}`,
          recurring: { interval: s.form[`line_items[${i}][price_data][recurring][interval]`] },
        },
      });
    }
    subs.set(id, {
      id,
      status: "active",
      customer: `cus_${n}`,
      cancel_at_period_end: false,
      cancel_at: null,
      current_period_start: now,
      current_period_end: now + 30 * 86400,
      start_date: now,
      metadata: { academy_org_plan: s.form["subscription_data[metadata][academy_org_plan]"] },
      items: { data: items },
      // A coupon at Checkout stays on the subscription, as with Stripe.
      discounts: s.form["discounts[0][coupon]"] ? [`di_${s.form["discounts[0][coupon]"]}`] : [],
    });
    Object.assign(s, { status: "complete", payment_status: "paid", customer: `cus_${n}`, subscription: id });
    return id;
  }

  const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: Record<string, unknown>) =>
    ctx().app.inject({
      method,
      url,
      remoteAddress: IP,
      headers: bearer(u.token),
      ...(payload === undefined ? {} : { payload }),
    });
  const hook = (type: string, object: Obj) => {
    const payload = JSON.stringify({ id: `evt_${++n}`, type, data: { object } });
    return ctx().app.inject({
      method: "POST",
      url: "/v1/payments/stripe/webhook",
      headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, SECRET) },
      payload,
    });
  };
  /** The plans as the admin console saves them (ADR 0096): straight into pricing_plans, from the seeded rows. */
  async function setPlans(change: (key: string, p: PlanRow) => PlanRow = (_k, p) => p) {
    const sql = ctx().services.sql;
    for (const p of original()) {
      const c = change(p.key, p);
      await sql`update pricing_plans set published = ${c.published}, learners = ${c.learners}, quotas = ${sql.json(c.quotas)}, updated_at = now() where key = ${p.key}`;
    }
  }
  /** A platform voucher as the admin console makes it (ADR 0222): one for an organisation is redeemed once. */
  async function voucher(v: {
    percentOff?: number;
    amountOffCents?: number;
    currency?: string;
    appliesTo: string;
    tenantId?: string;
    duration?: "once" | "months";
    durationMonths?: number;
  }) {
    const code = `T-${randomBytes(5).toString("hex").toUpperCase()}`;
    await ctx().services.sql`
      insert into platform_vouchers (code, percent_off, amount_off_cents, currency, applies_to, tenant_id, duration, duration_months, max_redemptions)
      values (${code}, ${v.percentOff ?? null}, ${v.amountOffCents ?? null}, ${v.currency ?? null}, ${v.appliesTo}, ${v.tenantId ?? null},
        ${v.duration ?? "once"}, ${v.durationMonths ?? null}, ${v.tenantId ? 1 : null})`;
    return { code };
  }
  return {
    sessions,
    subs,
    coupons,
    products,
    schedules,
    deletedItems,
    invoices,
    declined,
    fakeStripe,
    nextTerm,
    complete,
    call,
    hook,
    setPlans,
    voucher,
  };
}
