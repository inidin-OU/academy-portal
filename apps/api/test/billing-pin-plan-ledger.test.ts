import { createPublicPlanTestApp } from "./public-fixtures.js";
// Pins the effective plan (billing/plans.ts effectivePlan) and the platform's ledger (finance/ledger.ts, invoices and
// one-off Checkouts) as they are before they are cut into steps: which plan holds, add-ons on its quotas, and whose
// payment each Stripe object is booked as.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlanQuotas } from "@academy/contracts";
import { effectivePlan } from "../src/billing/plans.js";
import { recordPlatformPayment } from "../src/finance/ledger.js";
import type { StripeEvent } from "../src/payments/stripe.js";
import { signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicPlanTestApp();
}, 120000);
afterAll(async () => {
  await ctx?.close();
});

const sql = () => ctx.services.sql;
const tag = () => randomBytes(5).toString("hex");
const event = (type: string, object: Record<string, unknown>) =>
  ({ id: `evt_pin_${tag()}`, type, data: { object } }) as unknown as StripeEvent;
const booked = async (stripeId: string) =>
  (
    await sql()<
      {
        kind: string;
        accountId: string | null;
        tenantId: string | null;
        customerEmail: string | null;
        customerName: string | null;
        description: string;
        amountCents: number;
        taxCents: number;
        currency: string;
        status: string;
        invoiceUrl: string | null;
        invoicePdf: string | null;
        live: boolean;
        occurredAt: Date;
        paymentIntent: string | null;
      }[]
    >`select kind, account_id, tenant_id, customer_email, customer_name, description, amount_cents, tax_cents, currency,
        status, invoice_url, invoice_pdf, live, occurred_at, payment_intent from platform_payments where stripe_id = ${stripeId}`
  )[0];

describe("the effective plan", () => {
  it("is Free, then the plan given by hand with its add-ons on the quotas, then a beta plan, then Free again", async () => {
    const org = await signup(ctx.app);
    const tenant = org.user.tenantId;
    const free = await effectivePlan(sql(), tenant);
    expect(free).toMatchObject({ key: "free", source: "free", extraPacks: 0, until: null, beta: false });

    const [pro] = await sql()<
      { learners: number; quotas: PlanQuotas }[]
    >`select learners, quotas from pricing_plans where key = 'pro'`;
    await sql()`insert into organisation_plans (tenant_id, plan, extra_packs, note, addons)
      values (${tenant}, 'pro', 2, 'pin', ${sql().json({ factory_runs_25: 2, storage_100gb: 1 })})`;
    const given = await effectivePlan(sql(), tenant);
    expect(given).toMatchObject({ key: "pro", source: "manual", extraPacks: 2, until: null, beta: false });
    expect(given.learners).toBe(pro!.learners + 200);
    // A pack of runs adds its runs even where the plan names none; other quotas only where the plan has them.
    expect(given.quotas.factoryRuns).toBe((pro!.quotas.factoryRuns ?? 0) + 50);
    const media = pro!.quotas.mediaGb as number | undefined;
    expect(given.quotas.mediaGb).toBe(media === undefined ? undefined : media + 100);

    // A beta plan with an end and no subscription of the organisation's own: it holds, until its day.
    await sql()`update organisation_plans set beta = true, until = '2099-12-31', addons = '{}'::jsonb where tenant_id = ${tenant}`;
    const beta = await effectivePlan(sql(), tenant);
    expect(beta).toMatchObject({ key: "pro", source: "manual", beta: true, until: "2099-12-31", extraPacks: 2 });
    expect(beta.quotas).toEqual(pro!.quotas);

    // Its day is over: Free again.
    await sql()`update organisation_plans set until = '2000-01-01' where tenant_id = ${tenant}`;
    expect(await effectivePlan(sql(), tenant)).toMatchObject({ key: "free", source: "free", beta: false });
  });
});

describe("the platform's ledger", () => {
  it("books an invoice by its subscription, its add-on order or its order, and leaves the rest", async () => {
    // A subscription nobody knows: booked as "other", from the invoice's own fields.
    const paid = `in_pin_${tag()}`;
    await recordPlatformPayment(
      sql(),
      event("invoice.paid", {
        id: paid,
        subscription: `sub_pin_${tag()}`,
        payment_intent: { id: "pi_pin_1" },
        customer_email: "payer@pin.test",
        customer_name: "Pin Payer",
        lines: { data: [{ description: "Line one" }] },
        amount_paid: 0,
        total: 1200,
        total_tax_amounts: [{ amount: 100 }, { amount: 50 }],
        hosted_invoice_url: "https://invoice.stripe.test/i",
        invoice_pdf: "https://invoice.stripe.test/p",
        livemode: true,
        status_transitions: { paid_at: 1767225600 },
        created: 1767000000,
      }),
    );
    expect(await booked(paid)).toMatchObject({
      kind: "other",
      accountId: null,
      tenantId: null,
      customerEmail: "payer@pin.test",
      customerName: "Pin Payer",
      description: "Line one",
      amountCents: 1200,
      taxCents: 150,
      currency: "eur",
      status: "paid",
      invoiceUrl: "https://invoice.stripe.test/i",
      invoicePdf: "https://invoice.stripe.test/p",
      live: true,
      paymentIntent: "pi_pin_1",
    });
    expect((await booked(paid))!.occurredAt.getTime()).toBe(1767225600 * 1000);

    // Voided: the amount due, Stripe's tax, the invoice's description and its creation time.
    const voided = `in_pin_${tag()}`;
    await recordPlatformPayment(
      sql(),
      event("invoice.voided", {
        id: voided,
        parent: { subscription_details: { subscription: `sub_pin_${tag()}` } },
        amount_due: 300,
        total: 999,
        tax: 30,
        description: "Desc",
        currency: "usd",
        created: 1767000000,
      }),
    );
    expect(await booked(voided)).toMatchObject({
      kind: "other",
      description: "Desc",
      amountCents: 300,
      taxCents: 30,
      currency: "usd",
      status: "void",
      live: false,
    });
    expect((await booked(voided))!.occurredAt.getTime()).toBe(1767000000 * 1000);

    // An add-on order that isn't one, and an invoice with no order behind it: not booked.
    const noAddon = `in_pin_${tag()}`,
      noOrder = `in_pin_${tag()}`;
    await recordPlatformPayment(
      sql(),
      event("invoice.paid", { id: noAddon, metadata: { academy_addon_order: "nope" }, amount_paid: 5 }),
    );
    await recordPlatformPayment(sql(), event("invoice.payment_failed", { id: noOrder, amount_due: 5 }));
    expect(await booked(noAddon)).toBeUndefined();
    expect(await booked(noOrder)).toBeUndefined();
  });

  it("books a one-off Checkout by what its metadata names, and never a subscription's", async () => {
    const session = async (id: string, extra: Record<string, unknown>) =>
      recordPlatformPayment(sql(), event("checkout.session.async_payment_succeeded", { id, ...extra }));
    // Course features, a course and an add-on whose orders are gone: their kind, with no one and no description.
    const features = `cs_pin_${tag()}`,
      course = `cs_pin_${tag()}`,
      addon = `cs_pin_${tag()}`;
    await session(features, {
      metadata: { academy_course_feature_order: randomUUID(), academy_course_order: randomUUID() },
      customer_details: { email: "buyer@pin.test", name: "Pin Buyer" },
      amount_total: 500,
      total_details: { amount_tax: 80 },
      currency: "usd",
      payment_intent: "pi_pin_2",
      created: 1767000000,
    });
    await session(course, { metadata: { academy_course_order: randomUUID() }, amount_total: 700 });
    await session(addon, { metadata: { academy_addon_order: randomUUID() }, customer_email: "a@pin.test" });
    expect(await booked(features)).toMatchObject({
      kind: "course_feature",
      accountId: null,
      tenantId: null,
      description: "",
      customerEmail: "buyer@pin.test",
      customerName: "Pin Buyer",
      amountCents: 500,
      taxCents: 80,
      currency: "usd",
      status: "paid",
      invoiceUrl: null,
      paymentIntent: "pi_pin_2",
    });
    expect(await booked(course)).toMatchObject({ kind: "course_order", description: "", amountCents: 700 });
    expect(await booked(addon)).toMatchObject({
      kind: "organisation_addon",
      tenantId: null,
      description: "",
      customerEmail: "a@pin.test",
      amountCents: 0,
      currency: "eur",
    });

    // An offer bought through the platform's account without an order row: a sale; nothing named: "other".
    const offer = `cs_pin_${tag()}`,
      other = `cs_pin_${tag()}`;
    await session(offer, { metadata: { academy_offer_purchase: "1" }, amount_total: 900 });
    await recordPlatformPayment(
      sql(),
      event("checkout.session.async_payment_failed", { id: other, metadata: {}, amount_total: 100 }),
    );
    expect(await booked(offer)).toMatchObject({ kind: "organisation_sale", tenantId: null, description: "" });
    expect(await booked(other)).toMatchObject({ kind: "other", status: "failed", amountCents: 100 });

    // A subscription's Checkout and an unpaid one are not booked.
    const sub = `cs_pin_${tag()}`,
      unpaid = `cs_pin_${tag()}`;
    await recordPlatformPayment(
      sql(),
      event("checkout.session.completed", { id: sub, mode: "subscription", payment_status: "paid" }),
    );
    await recordPlatformPayment(sql(), event("checkout.session.completed", { id: unpaid, payment_status: "unpaid" }));
    expect(await booked(sub)).toBeUndefined();
    expect(await booked(unpaid)).toBeUndefined();
  });
});
