import { createPublicPlanTestApp } from "./public-fixtures.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationPlanView } from "@academy/contracts";
import { signWebhook } from "../src/payments/stripe.js";
import { addUser, bearer, signup, type TestContext } from "./helpers.js";

/** Add-ons bought once or asked for, and factory runs per plan (ADR 0413). */
const SECRET = "whsec_org_addons";
type Obj = Record<string, any>;
const sessions = new Map<string, Obj>(),
  products = new Map<string, Obj>();
let n = 0;

/** Stripe double: payment Checkout and products. */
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
        const id = `cs_addon_${++n}`;
        const s = {
          id,
          url: `https://checkout.stripe.test/${id}`,
          status: "open",
          payment_status: "unpaid",
          mode: f.get("mode"),
          currency: f.get("line_items[0][price_data][currency]"),
          amount_subtotal:
            Number(f.get("line_items[0][price_data][unit_amount]")) * Number(f.get("line_items[0][quantity]")),
          metadata: {
            academy_addon_order: f.get("metadata[academy_addon_order]"),
            tenant_id: f.get("metadata[tenant_id]"),
          },
          customer: null,
          payment_intent: null,
          form: Object.fromEntries(f),
        };
        sessions.set(id, s);
        return json(200, s);
      }
      const m = /^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(url);
      if (m) {
        const s = sessions.get(m[1]!)!;
        if (m[2] && s.status === "open") s.status = "expired";
        return json(200, s);
      }
      if (url === "/v1/products" && req.method === "POST") {
        const p = { id: f.get("id")!, name: f.get("name"), active: true };
        products.set(p.id, p);
        return json(200, p);
      }
      const pm = /^\/v1\/products\/([^/]+)$/.exec(url);
      if (pm) {
        const p = products.get(decodeURIComponent(pm[1]!));
        return p ? json(200, p) : json(404, { error: { type: "invalid_request_error" } });
      }
      json(404, { error: { message: `not here: ${url}` } });
    });
  });
}

let ctx: TestContext, stripe: Server;
const IP = "198.51.100.96";
const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: Record<string, unknown>) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: IP,
    headers: bearer(u.token),
    ...(payload === undefined ? {} : { payload }),
  });
const hook = (type: string, object: Obj) => {
  const payload = JSON.stringify({ id: `evt_${++n}`, type, data: { object } });
  return ctx.app.inject({
    method: "POST",
    url: "/v1/payments/stripe/webhook",
    headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, SECRET) },
    payload,
  });
};
/** Stripe takes the payment. */
const pay = (url: string) => {
  const s = sessions.get(url.split("/").pop()!)!;
  Object.assign(s, { status: "complete", payment_status: "paid", customer: `cus_${++n}`, payment_intent: `pi_${n}` });
  return s;
};
const order = (u: AuthResponse, title: string) => call(u, "POST", "/v1/admin/kit-orders", { title, language: "en" });
let published: string[] = [];

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  ctx = await createPublicPlanTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      secretKey: "sk_test_addons",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: true,
    },
  });
  published = (await ctx.services.sql<{ key: string }[]>`select key from pricing_plans where published`).map(
    (r) => r.key,
  );
}, 120000);
afterAll(async () => {
  if (!ctx) return;
  // Other suites share the database: the seeded, unpublished catalogue and plans come back.
  await ctx.services.sql`update organisation_addons set published = false`;
  await ctx.services.sql`update pricing_plans set published = (key = any(${published}))`;
  await ctx.close();
  stripe?.close();
});

describe("factory runs per plan", () => {
  it("count while unpublished, then hold the plan's runs a month and take packs beyond them", async () => {
    const owner = await signup(ctx.app);
    // Unpublished plans limit nothing (as every quota).
    for (const t of ["One", "Two", "Three"]) expect((await order(owner, `Course ${t}`)).statusCode).toBe(201);
    let v = (await call(owner, "GET", "/v1/admin/plan")).json() as OrganisationPlanView;
    expect(v.usage).toMatchObject({ factoryRuns: 3, runCredits: 0 });
    expect(v.quotas.factoryRuns).toBe(2);
    // Published: Free's 2 runs a month are used up.
    await ctx.services.sql`update pricing_plans set published = true`;
    const refused = await order(owner, "Course Four");
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("plan_quota_factory_runs");

    // A pack of 25 runs, bought once at Checkout.
    await ctx.services.sql`update organisation_addons set published = true where key = 'factory_runs_25'`;
    v = (await call(owner, "GET", "/v1/admin/plan")).json();
    expect(v.addons.map((a) => a.key)).toEqual(["factory_runs_25"]);
    const r = await call(owner, "POST", "/v1/admin/addons/checkout", { addon: "factory_runs_25", quantity: 2 });
    expect(r.statusCode, r.body).toBe(200);
    const s = sessions.get(r.json().url.split("/").pop())!;
    expect(s.form).toMatchObject({
      mode: "payment",
      "line_items[0][quantity]": "2",
      "line_items[0][price_data][unit_amount]": "500",
      "line_items[0][price_data][product]": "academy_addon_factory_runs_25",
      "tax_id_collection[enabled]": "true",
      "invoice_creation[enabled]": "true",
      "excluded_payment_method_types[0]": "klarna",
      success_url: "https://academy.example.test/admin/plan?addon=done",
    });
    expect(products.get("academy_addon_factory_runs_25")).toMatchObject({
      name: "Academy +25 course factory runs",
      active: true,
    });
    v = (await call(owner, "GET", "/v1/admin/plan")).json();
    expect(v.addonOrders[0]).toMatchObject({
      addon: "factory_runs_25",
      quantity: 2,
      amountCents: 1000,
      status: "pending",
    });
    // Paid: the webhook reads it back; the runs are there, once (a redelivered event changes nothing).
    pay(r.json().url);
    const event = {
      ...s,
      amount_total: s.amount_subtotal,
      customer_details: { email: owner.user.email, name: "Test" },
    };
    expect((await hook("checkout.session.completed", event)).json().outcome).toBe("organisation add-on");
    await hook("checkout.session.completed", event);
    v = (await call(owner, "GET", "/v1/admin/plan")).json();
    expect(v.addonOrders[0]).toMatchObject({ status: "fulfilled" });
    expect(v.usage.runCredits).toBe(50);
    const [pack] = await ctx.services.sql<{ runs: number; months: number }[]>`
      select runs, round(extract(epoch from expires_at - created_at) / 86400 / 30)::int as months from organisation_run_credits where tenant_id = ${owner.user.tenantId}`;
    expect(pack).toEqual({ runs: 50, months: 12 });
    // The next run is the pack's; a run that failed gives it back.
    const fifth = await order(owner, "Course Five");
    expect(fifth.statusCode, fifth.body).toBe(201);
    v = (await call(owner, "GET", "/v1/admin/plan")).json();
    expect(v.usage).toMatchObject({ factoryRuns: 3, runCredits: 49 });
    await ctx.services.sql`update kit_jobs set status = 'failed' where id = ${fifth.json().order.id}`;
    expect(((await call(owner, "GET", "/v1/admin/plan")).json() as OrganisationPlanView).usage.runCredits).toBe(50);
    // The payment is in the platform's ledger as an add-on.
    const [ledger] = await ctx.services.sql<
      { kind: string; tenantId: string }[]
    >`select kind, tenant_id from platform_payments where stripe_id = ${s.id}`;
    expect(ledger).toMatchObject({ kind: "organisation_addon", tenantId: owner.user.tenantId });
  });
});

describe("add-ons bought once or asked for", () => {
  it("onboarding opens a ticket for the platform's team once paid; hours are asked for with a ticket", async () => {
    const owner = await signup(ctx.app);
    await ctx.services.sql`update organisation_addons set published = true`;
    // Onboarding Team is for Team; the organisation is on Free.
    expect((await call(owner, "POST", "/v1/admin/addons/checkout", { addon: "onboarding_team" })).json().error).toBe(
      "addon_unavailable",
    );
    await ctx.services
      .sql`insert into organisation_plans (tenant_id, plan, note) values (${owner.user.tenantId}, 'pro', 'test')`;
    // Not more than the console allows, and nothing quoted is sold at Checkout, nor anything paid once by request.
    expect(
      (await call(owner, "POST", "/v1/admin/addons/checkout", { addon: "onboarding_team", quantity: 2 })).json().error,
    ).toBe("addon_quantity");
    expect((await call(owner, "POST", "/v1/admin/addons/checkout", { addon: "consulting_hour" })).json().error).toBe(
      "addon_unavailable",
    );
    expect(
      (
        await call(owner, "POST", "/v1/admin/addons/request", {
          addon: "onboarding_team",
          message: "Please plan our onboarding.",
        })
      ).json().error,
    ).toBe("addon_unavailable");
    // Only who runs the finances buys.
    const learner = await addUser(ctx.app, owner, "student", IP);
    expect((await call(learner, "POST", "/v1/admin/addons/checkout", { addon: "onboarding_team" })).statusCode).toBe(
      403,
    );

    const r = await call(owner, "POST", "/v1/admin/addons/checkout", { addon: "onboarding_team" });
    expect(r.statusCode, r.body).toBe(200);
    // A second try replaces the first Checkout.
    const r2 = await call(owner, "POST", "/v1/admin/addons/checkout", { addon: "onboarding_team" });
    expect(sessions.get(r.json().url.split("/").pop())!.status).toBe("expired");
    pay(r2.json().url);
    // Back from Stripe, the page reads it at once.
    const v = (await call(owner, "POST", "/v1/admin/addons/sync")).json() as OrganisationPlanView;
    expect(v.addonOrders.map((o) => [o.addon, o.status, o.amountCents])).toEqual([["onboarding_team", "paid", 500]]);
    const [t] = await ctx.services.sql<{ queue: string; category: string; subject: string }[]>`
      select t.queue, t.category, t.subject from support_tickets t join organisation_addon_orders o on o.ticket_id = t.id where o.tenant_id = ${owner.user.tenantId}`;
    expect(t).toEqual({ queue: "platform", category: "billing", subject: "Academy onboarding (Team)" });

    // Consulting by the hour: a ticket the team quotes; nothing is charged.
    const q = await call(owner, "POST", "/v1/admin/addons/request", {
      addon: "consulting_hour",
      quantity: 6,
      message: "We need help moving our old courses over.",
    });
    expect(q.statusCode, q.body).toBe(201);
    expect(q.json().order).toMatchObject({
      addon: "consulting_hour",
      quantity: 6,
      amountCents: null,
      status: "requested",
    });
    const [msg] = await ctx.services.sql<
      { body: string }[]
    >`select m.body from support_ticket_messages m join organisation_addon_orders o on o.ticket_id = m.ticket_id where o.id = ${q.json().order.id}`;
    expect(msg!.body).toContain("about 6 (5.00 EUR net per hour)");
    expect(msg!.body).toContain("We need help moving our old courses over.");
    // The team invoices it from the console; the paid invoice is an add-on in the platform's ledger.
    const invoice = {
      id: `in_${++n}`,
      metadata: { academy_addon_order: q.json().order.id },
      status: "paid",
      amount_paid: 3000,
      total: 3000,
      currency: "eur",
      customer_email: owner.user.email,
      lines: { data: [{ description: "Consulting, 6 h" }] },
      status_transitions: { paid_at: Math.floor(Date.now() / 1000) },
      created: Math.floor(Date.now() / 1000),
    };
    await hook("invoice.paid", invoice);
    const [paid] = await ctx.services.sql<
      { kind: string; tenantId: string; amountCents: number }[]
    >`select kind, tenant_id, amount_cents from platform_payments where stripe_id = ${invoice.id}`;
    expect(paid).toEqual({ kind: "organisation_addon", tenantId: owner.user.tenantId, amountCents: 3000 });
    await ctx.services.sql`update organisation_addons set published = false`;
  });
});

describe("factory runs started at the same moment", () => {
  it("never let runs started at the same moment pass the plan's runs or a pack's last one", async () => {
    const owner = await signup(ctx.app);
    await ctx.services.sql`update pricing_plans set published = true`;
    // Free holds 2 runs a month: of 5 at once, 2 start.
    const first = await Promise.all([1, 2, 3, 4, 5].map((i) => order(owner, `Parallel course ${i}`)));
    expect(first.map((r) => r.statusCode).sort()).toEqual([201, 201, 409, 409, 409]);
    // A pack with 1 run left: of 4 at once, 1 more starts and the pack is used once.
    const [pack] = await ctx.services.sql<{ id: string }[]>`
      insert into organisation_run_credits (tenant_id, runs, expires_at, note) values (${owner.user.tenantId}, 1, now() + interval '12 months', 'test') returning id`;
    const more = await Promise.all([1, 2, 3, 4].map((i) => order(owner, `Pack course ${i}`)));
    expect(more.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409]);
    const [uses] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from organisation_run_credit_uses where credit_id = ${pack!.id}`;
    expect(uses!.n).toBe(1);
  });

  it("takes at most 10 requests an hour per organisation", async () => {
    await ctx.services.sql`update organisation_addons set published = true where key = 'consulting_hour'`;
    const owner = await signup(ctx.app);
    await ctx.services.sql`insert into organisation_addon_orders (tenant_id, addon, quantity, status, message)
      select ${owner.user.tenantId}, 'consulting_hour', 1, 'requested', 'earlier' from generate_series(1, 10)`;
    const r = await call(owner, "POST", "/v1/admin/addons/request", {
      addon: "consulting_hour",
      quantity: 1,
      message: "One more, please.",
    });
    expect(r.statusCode, r.body).toBe(429);
    expect(r.json().error).toBe("too_many_attempts");
  });
});
