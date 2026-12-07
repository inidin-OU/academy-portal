/** Revalidate the exact add-on cancellations before adopting a scheduled plan, including a late Stripe webhook. */
import { addonEndsBy, addonFitsPlans, type PendingPlanChange } from "@academy/contracts";
import { offerStripe, providerId } from "../../payments/offers-stripe.js";
import { StripeError } from "../../payments/stripe.js";
import { addonCatalogue } from "../addons.js";
import { read, release, type SubCtx } from "./context.js";
import { queueBlockedPlan } from "./plan-notices.js";
import { ensureProduct, planProducts } from "./products.js";
import { addonProductOf, encoded, isAddonItem, type AddonItemRow } from "./shared.js";

/** Stripe may already have started the next phase. Restore the contracted items at their stored prices. */
async function restoreTerms(ctx: SubCtx, rows: AddonItemRow[], pending: PendingPlanChange) {
  const { cfg, p } = ctx;
  const all = (ctx.sub.items?.data ?? []) as Record<string, any>[];
  const items = all.filter((i) => !isAddonItem(i));
  const products = await planProducts(cfg, p.plan);
  const target = await planProducts(cfg, pending.plan);
  const plan = items.find((i) => providerId(i.price?.product) === target.plan);
  if (!plan) return;
  const pack = items.find((i) => i !== plan);
  const keep = rows.filter((r) => r.status !== "requested" && !addonEndsBy(r.status, r.endsAt, pending.from));
  if (
    products.plan === target.plan &&
    plan.price?.unit_amount === p.amountCents &&
    plan.price?.recurring?.interval === p.interval &&
    (pack?.quantity ?? 0) === p.extraPacks &&
    keep.every((r) => all.some((i) => i.metadata?.academy_addon_item === r.id && i.price?.unit_amount === r.unitCents))
  )
    return;
  const sold = (product: string, unit: number, quantity: number, id?: string) => ({
    ...(id ? { id } : {}),
    quantity,
    price_data: {
      product,
      currency: p.currency,
      unit_amount: unit,
      recurring: { interval: p.interval },
      ...(cfg.automaticTax ? { tax_behavior: "exclusive" } : {}),
    },
  });
  const updates: Record<string, unknown>[] = [sold(products.plan, p.amountCents, 1, plan.id)];
  if (p.extraPacks && p.extraCents !== null) updates.push(sold(products.pack, p.extraCents, p.extraPacks, pack?.id));
  else if (pack) updates.push({ id: pack.id, deleted: true });
  for (const row of keep) {
    const current = all.find((i) => i.metadata?.academy_addon_item === row.id);
    updates.push({
      ...sold(await ensureProduct(cfg, addonProductOf(row.addon)), row.unitCents, 1, current?.id),
      metadata: { academy_addon_item: row.id },
    });
  }
  await offerStripe(
    cfg,
    "POST",
    `subscriptions/${encoded(ctx.subId)}`,
    {
      items: updates,
      proration_behavior: "always_invoice",
      proration_date: Math.floor(Date.parse(pending.from) / 1000),
    },
    `rollback-plan-${p.id}-${p.scheduleId}`,
  );
  ctx.sub = await read(ctx);
}

/** A conflicting order withdraws the plan and all its conditional cancellations together under the subscription lock. */
export async function guardPendingAddons(ctx: SubCtx) {
  const { tx, p, pending } = ctx;
  if (!pending || !p.tenantId) return;
  const catalogue = await addonCatalogue(tx);
  const rows = await tx<AddonItemRow[]>`select * from organisation_subscription_addons where subscription_id = ${p.id}
    and status in ('requested','active','ending') order by id for update`;
  const blocked = rows.find((row) => {
    const plans = catalogue.find((a) => a.key === row.addon)?.plans ?? [];
    if (addonFitsPlans(plans, pending.plan) || addonEndsBy(row.status, row.endsAt, pending.from)) return false;
    return (
      (row.endsAt !== null && row.endsAt.getTime() > Date.parse(pending.from)) ||
      !pending.cancelAddons?.some((a) => a.id === row.id && a.addon === row.addon)
    );
  });
  if (!blocked) return;
  const start = Number(ctx.sub.current_period_start);
  const held = providerId(ctx.sub.schedule);
  const phaseStarted = start >= Date.parse(pending.from) / 1000 || !held;
  await release(ctx);
  if (phaseStarted) await restoreTerms(ctx, rows, pending);
  await queueBlockedPlan(tx, { id: p.id, tenantId: p.tenantId, from: pending.from, addon: blocked.addon });
}

/** An unactivated order has no Stripe item to disappear. End it only when the entire confirmed change is adopted. */
export async function endConfirmedAddons(ctx: SubCtx, pending: PendingPlanChange, all: Record<string, any>[]) {
  const ids = pending.cancelAddons?.map((row) => row.id) ?? [];
  if (!ids.length) return;
  if (all.some((item) => ids.includes(item.metadata?.academy_addon_item)))
    throw new StripeError(502, "scheduled add-on is still billed");
  await ctx.tx`update organisation_subscription_addons set close_setup_ticket = (status = 'requested'), status = 'ended', ended_at = now()
    where subscription_id = ${ctx.p.id} and id = any(${ids}) and status <> 'ended'`;
}
