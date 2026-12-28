/**
 * Yearly to a bigger monthly plan: the surcharge for the rest of the paid year on an invoice of its own, paid
 * before the items change, then the monthly plan from the year's end.
 */
import { upgradeSurcharge, type PricingPlanKey } from "@academy/contracts";
import { randomUUID } from "node:crypto";
import { offerStripe, providerId } from "../../payments/offers-stripe.js";
import { StripeError } from "../../payments/stripe.js";
import { read, type SubCtx } from "./context.js";
import { expiredItemUpdates, itemUpdates, scheduleNext, type PlanChange } from "./plan-change.js";
import { PLAN_PRODUCTS, type PlanLines } from "./products.js";
import { encoded, PlanRefusal, seconds, termCents } from "./shared.js";
import { failedWith } from "../../logging/ignored.js";

/** The surcharge to charge: the bigger plan, its product, the amount and days, and the customer who pays. */
interface Surcharge {
  plan: PricingPlanKey;
  product: string;
  due: ReturnType<typeof upgradeSurcharge>;
  customer: string | null;
}

/** Charges the surcharge on an invoice of its own; not paid, the invoice is voided and nothing changes. */
async function chargeSurcharge(ctx: SubCtx, s: Surcharge): Promise<void> {
  const { p, cfg, sub } = ctx;
  const { due, customer } = s;
  const key = `org-upgrade-${p.id}-${randomUUID()}`;
  const metadata = {
    academy_org_plan: p.id,
    tenant_id: p.tenantId ?? "",
    academy_upgrade_to: s.plan,
  };
  const invoice = await offerStripe(
    cfg,
    "POST",
    "invoices",
    {
      customer,
      collection_method: "charge_automatically",
      auto_advance: false,
      pending_invoice_items_behavior: "exclude",
      currency: p.currency,
      metadata,
      ...(providerId(sub.default_payment_method)
        ? { default_payment_method: providerId(sub.default_payment_method) }
        : {}),
      ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
    },
    `${key}-invoice`,
  );
  await offerStripe(
    cfg,
    "POST",
    "invoiceitems",
    {
      customer,
      invoice: invoice.id,
      quantity: 1,
      metadata,
      description: `${PLAN_PRODUCTS[s.plan as Exclude<PricingPlanKey, "free">].name} instead of ${PLAN_PRODUCTS[p.plan as Exclude<PricingPlanKey, "free">]?.name ?? p.plan} for the rest of the paid year: ${due.daysLeft} of ${due.termDays} days`,
      price_data: {
        currency: p.currency,
        product: s.product,
        unit_amount: due.cents,
        ...(cfg.automaticTax ? { tax_behavior: "exclusive" } : {}),
      },
    },
    `${key}-item`,
  );
  await offerStripe(
    cfg,
    "POST",
    `invoices/${encoded(String(invoice.id))}/finalize`,
    { auto_advance: false },
    `${key}-finalize`,
  );
  try {
    const paid = await offerStripe(cfg, "POST", `invoices/${encoded(String(invoice.id))}/pay`, {}, `${key}-pay`);
    if (paid.status !== "paid") throw new StripeError(402, "surcharge not paid");
  } catch (err) {
    // Not paid: nothing changes, and the invoice is voided so nobody owes it.
    await offerStripe(cfg, "POST", `invoices/${encoded(String(invoice.id))}/void`, {}, `${key}-void`).catch(
      failedWith(
        "billing.upgrade-invoice-void",
        "an unpaid surcharge invoice couldn't be voided at Stripe: it stays open there",
        undefined,
        { fields: { invoice: String(invoice.id) } },
      ),
    );
    if (err instanceof StripeError && err.status < 500)
      throw new PlanRefusal(
        "upgrade_payment_failed",
        "the surcharge couldn't be charged; check the payment method in the portal",
      );
    throw err;
  }
}

/**
 * Yearly to a bigger monthly plan: the bigger plan at once for the rest of the paid year, the difference pro rata
 * by days on one invoice of its own, paid before anything changes; from the year's end the plan runs monthly (a
 * schedule, as for less).
 */
export async function upgradeYearToMonth(ctx: SubCtx, c: PlanChange, year: PlanLines): Promise<void> {
  const { cfg, subId } = ctx;
  const { change, yearAmount, yearPacks } = c;
  const start = seconds(ctx.sub.current_period_start),
    end = seconds(ctx.sub.current_period_end);
  if (!start || !end) throw new StripeError(502, "subscription without a current period");
  const toTotal = termCents(yearAmount, year.extra, yearPacks);
  const due = upgradeSurcharge(c.fromTotal, toTotal, new Date(), start, end);
  const customer = providerId(ctx.sub.customer);
  if (due.cents > 0)
    await chargeSurcharge(ctx, { plan: change.plan, product: year.items[0]!.price_data.product, due, customer });
  // The bigger plan for the rest of the year, without Stripe's own proration (the invoice above is it).
  const update = [...itemUpdates(ctx, year.items, change.extraPacks), ...expiredItemUpdates(ctx, c)];
  await offerStripe(cfg, "POST", `subscriptions/${encoded(subId)}`, {
    items: update,
    proration_behavior: "none",
    cancel_at_period_end: false,
  });
  ctx.terms.plan = change.plan;
  ctx.terms.amount = yearAmount;
  ctx.terms.packs = yearPacks;
  ctx.terms.extraCents = year.extra;
  ctx.sub = await read(ctx);
  await scheduleNext(ctx, c);
  ctx.sub = await read(ctx);
}
