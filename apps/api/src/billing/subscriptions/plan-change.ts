/**
 * Changing a running plan: the new choice priced and checked against the add-ons, a change at once with Stripe's
 * proration, or the next term held in a subscription schedule (ADR 0412).
 */
import { planChangeTiming, type PlanChangeTiming } from "@academy/contracts";
import { offerStripe, providerId } from "../../payments/offers-stripe.js";
import { StripeError } from "../../payments/stripe.js";
import { addonCatalogue } from "../addons.js";
import { changeAddons } from "./addon-eligibility.js";
import { read, type SubCtx } from "./context.js";
import { ensureProduct, lineItems, planProducts, type PlanLines } from "./products.js";
import {
  addonProductOf,
  addonUnit,
  encoded,
  isAddonItem,
  priceOf,
  seconds,
  termCents,
  type AddonItemRow,
  type ReconcileOpts,
} from "./shared.js";

/** A plan change worked out before anything at Stripe changes: the new items, the add-ons kept, and its timing. */
export interface PlanChange {
  change: NonNullable<ReconcileOpts["change"]>;
  na: number;
  extra: number | null;
  items: PlanLines["items"];
  newPacks: number;
  same: boolean;
  catalogue: Awaited<ReturnType<typeof addonCatalogue>>;
  kept: AddonItemRow[];
  ending: AddonItemRow[];
  expired: AddonItemRow[];
  yearAmount: number;
  /** The new choice priced for a year, only from yearly to monthly. */
  year: PlanLines | null;
  yearPacks: number;
  fromTotal: number;
  timing: PlanChangeTiming;
}

/** Prices the new choice and decides when it applies; refuses a plan the subscription's add-ons aren't for. */
export async function prepareChange(ctx: SubCtx, change: PlanChange["change"]): Promise<PlanChange> {
  const { tx, p, cfg } = ctx;
  const { p: np, amount: na } = await priceOf(tx, change.plan, change.interval);
  // The plan's own active products (see `ensureProduct`), also for subscriptions bought before them.
  const { extra, items } = lineItems(np, na, {
    interval: change.interval,
    packs: change.extraPacks,
    automaticTax: cfg.automaticTax,
    products: await planProducts(cfg, change.plan),
  });
  const newPacks = items[1] ? change.extraPacks : 0;
  const same = change.plan === p.plan && change.interval === p.interval && newPacks === p.extraPacks;
  // Add-ons go with the plan (ADR 0415): a plan they aren't for waits until they are cancelled; on a new interval
  // they cost that interval's price.
  const catalogue = await addonCatalogue(tx);
  const rows = await tx<
    AddonItemRow[]
  >`select * from organisation_subscription_addons where subscription_id = ${p.id} and status in ('requested', 'active', 'ending')`;
  // Yearly to monthly: the new choice priced for a year decides whether it is an upgrade.
  const yearAmount = np.yearlyCents ?? np.monthlyCents * 12;
  const year =
    change.interval === "month" && p.interval === "year"
      ? lineItems(np, yearAmount, {
          interval: "year",
          packs: change.extraPacks,
          automaticTax: cfg.automaticTax,
          products: await planProducts(cfg, change.plan),
        })
      : null;
  const yearPacks = year?.items[1] ? change.extraPacks : 0;
  const fromTotal = termCents(p.amountCents, p.extraCents, p.extraPacks);
  const timing = change.atPeriodEnd
    ? "period_end"
    : planChangeTiming(
        { interval: p.interval, totalCents: fromTotal },
        {
          interval: change.interval,
          totalCents: termCents(na, extra, newPacks),
          ...(year ? { yearlyTotalCents: termCents(yearAmount, year.extra, yearPacks) } : {}),
        },
      );
  const periodEnd = seconds(ctx.sub.current_period_end) ?? p.periodEnd;
  const scheduled = timing === "period_end";
  if (!periodEnd && (scheduled || rows.length)) throw new StripeError(502, "subscription without a current period");
  const now = new Date();
  const { kept, ending, expired } = changeAddons(rows, catalogue, change, {
    at: scheduled && periodEnd ? periodEnd : now,
    periodEnd: periodEnd ?? now,
    scheduled,
  });
  return {
    change,
    na,
    extra,
    items,
    newPacks,
    same,
    catalogue,
    kept,
    ending,
    expired,
    yearAmount,
    year,
    yearPacks,
    fromTotal,
    timing,
  };
}

/** An add-on item's price on the new plan's interval, under the add-on's own product. */
async function addonPrice(ctx: SubCtx, c: PlanChange, r: AddonItemRow) {
  const { p, cfg } = ctx;
  const a = c.catalogue.find((x) => x.key === r.addon)!;
  return {
    currency: p.currency,
    unit_amount: addonUnit(a, c.change.interval),
    recurring: { interval: c.change.interval },
    product: await ensureProduct(cfg, addonProductOf(r.addon)),
    ...(cfg.automaticTax ? { tax_behavior: "exclusive" } : {}),
  };
}

/**
 * The next term in a subscription schedule (ADR 0412): the first phase is today's items until the
 * term's end, the second the new items for one term. Both phases keep the subscription's discount.
 */
export async function scheduleNext(ctx: SubCtx, c: PlanChange): Promise<void> {
  const { p, cfg, subId } = ctx;
  const { change, items, kept } = c;
  const created = await offerStripe(cfg, "POST", "subscription_schedules", { from_subscription: subId });
  const first = created.phases?.[0] as Record<string, any> | undefined;
  const nextAt = seconds(first?.end_date);
  if (!first || !nextAt) throw new StripeError(502, "schedule without a first phase");
  const discounts = ((first.discounts ?? []) as Record<string, unknown>[]).map((d) =>
    providerId(d.discount) ? { discount: providerId(d.discount) } : { coupon: providerId(d.coupon) },
  );

  const billed = kept.filter((r) => r.status === "active" || (r.status === "ending" && r.endsAt && r.endsAt > nextAt));
  const metadata = { academy_org_plan: p.id, tenant_id: p.tenantId ?? "" };
  await offerStripe(cfg, "POST", `subscription_schedules/${encoded(String(created.id))}`, {
    end_behavior: "release",
    proration_behavior: "none",
    metadata,
    phases: [
      {
        items: ((first.items ?? []) as Record<string, any>[]).map((i) => ({
          price: providerId(i.price),
          quantity: i.quantity ?? 1,
        })),
        start_date: first.start_date,
        end_date: first.end_date,
        metadata,
        ...(discounts.length ? { discounts } : {}),
      },
      {
        items: [
          ...items.map((i) => ({ price_data: i.price_data, quantity: i.quantity })),
          ...(await Promise.all(
            billed.map(async (r) => ({
              price_data: await addonPrice(ctx, c, r),
              quantity: 1,
              metadata: { academy_addon_item: r.id },
            })),
          )),
        ],
        iterations: 1,
        metadata,
        proration_behavior: "none",
        ...(discounts.length ? { discounts } : {}),
        ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
      },
    ],
  });
  ctx.pending = {
    plan: change.plan,
    interval: change.interval,
    extraPacks: c.newPacks,
    amountCents: c.na,
    extraCents: c.extra,
    from: nextAt.toISOString(),
    ...(c.ending.length ? { cancelAddons: c.ending.map(({ id, addon }) => ({ id, addon })) } : {}),
    addonUnits: Object.fromEntries(
      billed.map((r) => [
        r.id,
        addonUnit(
          c.catalogue.find((x) => x.key === r.addon)!,
          change.interval,
        ),
      ]),
    ),
  };
}

/** Remove elapsed add-ons still present at Stripe as part of the same immediate plan update. */
export function expiredItemUpdates(ctx: SubCtx, change: PlanChange) {
  const expired = new Set(change.expired.map((r) => r.id));
  const items = (ctx.sub.items?.data ?? []) as Record<string, any>[];
  return items
    .filter((i) => isAddonItem(i) && expired.has(i.metadata?.academy_addon_item))
    .map((i) => ({ id: i.id, deleted: true }));
}

/** The plan and packs items of today's subscription, apart from the add-ons. */
function planItems(ctx: SubCtx) {
  const current = ((ctx.sub.items?.data ?? []) as Record<string, any>[]).filter((i) => !isAddonItem(i));
  const planItem = current.find((i) => i.price?.unit_amount === ctx.p.amountCents && i.quantity === 1) ?? current[0];
  return { planItem, packItem: current.find((i) => i !== planItem) };
}

/** The item updates that put the new plan item in place of today's and make the packs item follow. */
export function itemUpdates(ctx: SubCtx, items: PlanLines["items"], packs: number): Record<string, unknown>[] {
  const { planItem, packItem } = planItems(ctx);
  const update: Record<string, unknown>[] = [{ id: planItem?.id, price_data: items[0]!.price_data, quantity: 1 }];
  if (items[1] && packItem) update.push({ id: packItem.id, price_data: items[1].price_data, quantity: packs });
  else if (items[1]) update.push({ price_data: items[1].price_data, quantity: packs });
  else if (packItem) update.push({ id: packItem.id, deleted: true });
  return update;
}

/**
 * More: the new plan replaces the plan item, the packs item follows; Stripe invoices the difference for the rest
 * of the term at once (ADR 0415).
 */
export async function changeNow(ctx: SubCtx, c: PlanChange): Promise<void> {
  const { tx, p, cfg, subId } = ctx;
  const { change, kept, catalogue } = c;
  const update = itemUpdates(ctx, c.items, change.extraPacks);
  update.push(...expiredItemUpdates(ctx, c));
  // Stripe holds one interval per subscription: the add-ons follow a new one.
  const moved = change.interval !== p.interval ? kept.filter((r) => r.stripeItemId && r.status !== "requested") : [];
  for (const r of moved)
    update.push({
      id: r.stripeItemId,
      price_data: await addonPrice(ctx, c, r),
      quantity: 1,
      metadata: { academy_addon_item: r.id },
    });
  await offerStripe(cfg, "POST", `subscriptions/${encoded(subId)}`, {
    items: update,
    proration_behavior: "always_invoice",
    cancel_at_period_end: false,
  });
  for (const r of moved) {
    const a = catalogue.find((x) => x.key === r.addon)!;
    await tx`update organisation_subscription_addons set unit_cents = ${addonUnit(a, change.interval)}, interval = ${change.interval} where id = ${r.id}`;
  }
  ctx.terms.plan = change.plan;
  ctx.terms.interval = change.interval;
  ctx.terms.amount = c.na;
  ctx.terms.packs = c.newPacks;
  ctx.terms.extraCents = c.extra;
  ctx.sub = await read(ctx);
}
