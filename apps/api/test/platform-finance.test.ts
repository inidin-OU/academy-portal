import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signWebhook } from "../src/payments/stripe.js";
import { recordPlatformPayment } from "../src/finance/ledger.js";
import { createTestApp, operatorSession, signup, uniqueSlug, type TestContext } from "./helpers.js";

const SECRET = "whsec_finance_test";
type Obj = Record<string, unknown>;
let ctx: TestContext,
  stripe: Server,
  n = 0;
const IP = "198.51.100.83";

/** A Stripe double: nothing the webhook needs to ask for. */
function fakeStripe(): Server {
  return createServer((_req, res) => {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "not in the double" } }));
  });
}

const hook = (type: string, object: Obj) => {
  const payload = JSON.stringify({ id: `evt_fin_${++n}`, type, data: { object } });
  return ctx.app.inject({
    method: "POST",
    url: "/v1/payments/stripe/webhook",
    headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, SECRET) },
    payload,
  });
};

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    stripe: {
      secretKey: "sk_test_finance",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  });
}, 120000);
afterAll(async () => {
  await ctx?.close();
  stripe?.close();
});

describe("the platform's finances (ADR 0152)", () => {
  it("books what the webhook reports and shows who paid what", async () => {
    const email = `${uniqueSlug("buyer")}@learner.test`;
    await operatorSession(ctx, email, IP);
    const [buyer] = await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`;
    const tag = uniqueSlug("x");

    // Features of a course bought through Checkout (ADR 0437), then refunded.
    const org = await signup(ctx.app);
    const [course] = await ctx.services.sql<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${org.user.tenantId}, ${uniqueSlug("own")}, 'Own course', '', ${org.user.id}, ${buyer!.id}) returning id`;
    const [features] = await ctx.services.sql<{ id: string }[]>`
      insert into course_feature_orders (account_id, course_id, pay, amount_cents, currency, checkout_id, waiver_at, waiver_two_step)
      values (${buyer!.id}, ${course!.id}, 'money', 499, 'eur', ${`cs_${tag}`}, now(), true) returning id`;
    await ctx.services
      .sql`insert into course_feature_grants (account_id, course_id, feature_order_id, feature, size, cents) values (${buyer!.id}, ${course!.id}, ${features!.id}, 'audio_narrated', 'short', 499)`;
    expect(
      (
        await hook("checkout.session.completed", {
          id: `cs_${tag}`,
          mode: "payment",
          payment_status: "paid",
          amount_total: 499,
          currency: "eur",
          payment_intent: `pi_${tag}`,
          metadata: { academy_course_feature_order: features!.id },
          customer_details: { email },
          created: Math.floor(Date.now() / 1000) - 60,
        })
      ).statusCode,
    ).toBe(200);
    // The webhook marked the purchase paid and its feature ordered.
    expect(
      (
        await ctx.services.sql<
          { status: string }[]
        >`select status from course_feature_grants where feature_order_id = ${features!.id}`
      )[0]!.status,
    ).toBe("ordered");

    // Premium: a paid invoice, then a failed one.
    await ctx.services.sql`
      insert into premium_subscriptions (account_id, interval, amount_cents, currency, status, subscription_id, terms_url, terms_accepted_at)
      values (${buyer!.id}, 'month', 999, 'eur', 'active', ${`sub_${tag}`}, 'https://academy.example.test/terms', now())`;
    const invoice = (id: string, at: number) => ({
      id,
      subscription: `sub_${tag}`,
      amount_paid: 999,
      amount_due: 999,
      total: 999,
      tax: 160,
      currency: "eur",
      hosted_invoice_url: `https://invoice.stripe.test/${id}`,
      status_transitions: { paid_at: at },
      created: at,
      lines: { data: [{ description: "Premium" }] },
    });
    const now = Math.floor(Date.now() / 1000);
    await recordPlatformPayment(ctx.services.sql, {
      id: "evt_a",
      type: "invoice.paid",
      data: { object: invoice(`in_${tag}_1`, now - 30) },
    });
    await recordPlatformPayment(ctx.services.sql, {
      id: "evt_b",
      type: "invoice.payment_failed",
      data: { object: invoice(`in_${tag}_2`, now) },
    });
    expect(
      (await hook("charge.refunded", { id: `ch_${tag}`, payment_intent: `pi_${tag}`, amount_refunded: 499 }))
        .statusCode,
    ).toBe(200);

    // The ledger the admin console's Finanzen read (ADR 0152): one row per payment, by the account that paid.
    const rows = await ctx.services.sql<
      {
        kind: string;
        status: string;
        amountCents: number;
        refundedCents: number;
        taxCents: number;
        invoiceUrl: string | null;
        customerEmail: string | null;
        stripeId: string;
      }[]
    >`
      select kind, status, amount_cents, refunded_cents, tax_cents, invoice_url, customer_email, stripe_id from platform_payments where account_id = ${buyer!.id}`;
    expect(rows).toHaveLength(3);
    expect(rows.map((p) => [p.kind, p.status])).toEqual(
      expect.arrayContaining([
        ["course_feature", "refunded"],
        ["premium", "paid"],
        ["premium", "failed"],
      ]),
    );
    // Only the Premium invoice is left as revenue: the features were refunded, the failed invoice brought nothing.
    expect(rows.filter((p) => p.status !== "failed").reduce((sum, p) => sum + p.amountCents - p.refundedCents, 0)).toBe(
      999,
    );
    expect(rows.find((p) => p.status === "paid")).toMatchObject({
      taxCents: 160,
      invoiceUrl: `https://invoice.stripe.test/in_${tag}_1`,
      stripeId: `in_${tag}_1`,
    });
    expect(rows.find((p) => p.kind === "course_feature")).toMatchObject({
      amountCents: 499,
      refundedCents: 499,
      customerEmail: email,
    });
  });
  it("books a subscription's first invoice to its owner even when it comes before the Checkout", async () => {
    const sql = ctx.services.sql,
      tag = uniqueSlug("first"),
      now = Math.floor(Date.now() / 1000);
    // The plan's row as Checkout leaves it: no subscription id yet, which the Checkout's completion brings.
    const org = await signup(ctx.app);
    const [plan] = await sql<
      { id: string }[]
    >`insert into organisation_subscriptions (tenant_id, plan, interval, amount_cents, currency, status)
      values (${org.user.tenantId}, 'business', 'year', 699000, 'eur', 'pending') returning id`;
    const email = `${uniqueSlug("pro")}@learner.test`;
    await operatorSession(ctx, email, IP);
    const [buyer] = await sql<{ id: string }[]>`select id from accounts where email = ${email}`;
    const [premium] = await sql<
      { id: string }[]
    >`insert into premium_subscriptions (account_id, interval, amount_cents, currency, status, terms_url, terms_accepted_at)
      values (${buyer!.id}, 'month', 999, 'eur', 'pending', 'https://academy.example.test/terms', now()) returning id`;
    const invoice = (id: string, sub: string, extra: Obj) => ({
      id,
      subscription: sub,
      amount_paid: 699000,
      total: 699000,
      currency: "eur",
      status_transitions: { paid_at: now },
      created: now,
      lines: { data: [{ description: "1 × Academy Business" }] },
      ...extra,
    });

    // The subscription's metadata on the invoice (API 2024-06-20), and under parent (later versions).
    await recordPlatformPayment(sql, {
      id: "evt_f1",
      type: "invoice.paid",
      data: {
        object: invoice(`in_${tag}_plan`, `sub_${tag}_plan`, {
          subscription_details: { metadata: { academy_org_plan: plan!.id, tenant_id: org.user.tenantId } },
        }),
      },
    });
    await recordPlatformPayment(sql, {
      id: "evt_f2",
      type: "invoice.paid",
      data: {
        object: invoice(`in_${tag}_pro`, `sub_${tag}_pro`, {
          subscription: null,
          parent: {
            subscription_details: {
              subscription: `sub_${tag}_pro`,
              metadata: { academy_premium: premium!.id, account_id: buyer!.id },
            },
          },
        }),
      },
    });
    // Nothing to go by: still booked, as other.
    await recordPlatformPayment(sql, {
      id: "evt_f3",
      type: "invoice.paid",
      data: {
        object: invoice(`in_${tag}_x`, `sub_${tag}_x`, {
          subscription_details: { metadata: { academy_org_plan: "not-an-id" } },
        }),
      },
    });

    const rows = await sql<{ stripeId: string; kind: string; tenantId: string | null; accountId: string | null }[]>`
      select stripe_id, kind, tenant_id, account_id from platform_payments where stripe_id like ${`in_${tag}_%`} order by stripe_id`;
    expect(rows).toEqual([
      { stripeId: `in_${tag}_plan`, kind: "organisation_plan", tenantId: org.user.tenantId, accountId: null },
      { stripeId: `in_${tag}_pro`, kind: "premium", tenantId: null, accountId: buyer!.id },
      { stripeId: `in_${tag}_x`, kind: "other", tenantId: null, accountId: null },
    ]);
  });

  it("names an add-on invoiced from the console after the add-on, not after its first line", async () => {
    const sql = ctx.services.sql,
      tag = uniqueSlug("addon"),
      now = Math.floor(Date.now() / 1000);
    const org = await signup(ctx.app);
    const [order] = await sql<
      { id: string }[]
    >`insert into organisation_addon_orders (tenant_id, addon, quantity, status, message)
      values (${org.user.tenantId}, 'consulting_hour', 3, 'fulfilled', 'Rollout') returning id`;
    await recordPlatformPayment(sql, {
      id: "evt_f4",
      type: "invoice.paid",
      data: {
        object: {
          id: `in_${tag}`,
          amount_paid: 47500,
          total: 47500,
          currency: "eur",
          metadata: { academy_addon_order: order!.id },
          status_transitions: { paid_at: now },
          created: now,
          lines: { data: [{ description: "Workshop material" }] },
        },
      },
    });
    const [row] = await sql<{ kind: string; tenantId: string; description: string; amountCents: number }[]>`
      select kind, tenant_id, description, amount_cents from platform_payments where stripe_id = ${`in_${tag}`}`;
    expect(row).toEqual({
      kind: "organisation_addon",
      tenantId: org.user.tenantId,
      description: "consulting_hour × 3",
      amountCents: 47500,
    });
  });
});
