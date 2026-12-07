/**
 * Reading an organisation's plan back from Stripe on its locked row: the Checkout, the subscription and the one
 * action asked for, the items checked against what was sold, then the row written and, if asked, the portal.
 */
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { offerStripe, providerId } from "../../payments/offers-stripe.js";
import { StripeError, type StripeConfig } from "../../payments/stripe.js";
import { read, release, type ReconcileCtx, type SubCtx } from "./context.js";
import { changeNow, prepareChange, scheduleNext, type PlanChange } from "./plan-change.js";
import { upgradeYearToMonth } from "./plan-upgrade.js";
import { guardPendingAddons, endConfirmedAddons } from "./pending-addons.js";
import {
  encoded,
  httpsUrl,
  isAddonItem,
  PlanRefusal,
  platformStripe,
  seconds,
  statusOf,
  type AddonItemRow,
  type OrgDeps,
  type OrgSubRow,
  type ReconcileOpts,
} from "./shared.js";

/** The Checkout Session behind the row, checked for its binding; an organisation being deleted ends an open one. */
async function readSession(cfg: StripeConfig, p: OrgSubRow, checkoutId: string, erasing: boolean) {
  let session = await offerStripe(cfg, "GET", `checkout/sessions/${encoded(checkoutId)}`);
  if (session.metadata?.academy_org_plan !== p.id || session.mode !== "subscription")
    throw new StripeError(502, "Checkout binding mismatch");
  if (erasing && session.status === "open")
    session = await offerStripe(
      cfg,
      "POST",
      `checkout/sessions/${encoded(checkoutId)}/expire`,
      {},
      `expire-org-${p.id}`,
    );
  return session;
}

/** A new choice of plan: priced first, then whatever waits for the next term released, then applied. */
async function changePlan(ctx: SubCtx, change: PlanChange["change"]): Promise<void> {
  const c = await prepareChange(ctx, change);
  // Whatever was planned for the next term gives way to the new choice; choosing today's plan only withdraws it.
  await release(ctx);
  if (c.same) {
    /* nothing more */
  } else if (c.timing === "upgrade_now" && c.year) await upgradeYearToMonth(ctx, c, c.year);
  else if (c.timing === "now") await changeNow(ctx, c);
  else {
    // Less: the paid term runs out as bought, then the subscription goes on with the new items (ADR 0412).
    await scheduleNext(ctx, c);
    ctx.sub = await read(ctx);
  }
}

/** The one action asked for, in this precedence: erasing, cancelling, resuming, withdrawing a change, changing. */
async function applyAction(ctx: SubCtx): Promise<void> {
  const { cfg, subId, opts, erasing } = ctx;
  const open = !["canceled", "incomplete_expired"].includes(ctx.sub.status);
  if (erasing && open) {
    await release(ctx);
    await offerStripe(cfg, "DELETE", `subscriptions/${encoded(subId)}`);
    ctx.sub = await read(ctx);
  } else if (opts.cancel && open && !ctx.sub.cancel_at_period_end) {
    await release(ctx);
    await offerStripe(cfg, "POST", `subscriptions/${encoded(subId)}`, { cancel_at_period_end: true });
    ctx.sub = await read(ctx);
  } else if (opts.resume && open && ctx.sub.cancel_at_period_end) {
    await offerStripe(cfg, "POST", `subscriptions/${encoded(subId)}`, { cancel_at_period_end: false });
    ctx.sub = await read(ctx);
  } else if (opts.withdrawChange && open) await release(ctx);
  else if (opts.change && open) await changePlan(ctx, opts.change);
}

/** The packs sold if the items are a plan at these terms (and its packs); null if they aren't. */
function sold(
  items: Record<string, any>[],
  currency: string,
  s: { amount: number; interval: "month" | "year"; extraCents: number | null },
): { packs: number } | null {
  const planItem = items.find(
    (i) => i.price?.unit_amount === s.amount && i.price?.recurring?.interval === s.interval && i.quantity === 1,
  );
  if (!planItem || planItem.price?.currency !== currency) return null;
  const packItem = items.find((i) => i !== planItem);
  if (packItem && (packItem.price?.unit_amount !== s.extraCents || packItem.price?.recurring?.interval !== s.interval))
    return null;
  return { packs: packItem ? Number(packItem.quantity) : 0 };
}

/**
 * Checks the subscription's binding and its items against the terms; a waiting change whose next term began
 * becomes the plan. Returns all items and the add-on prices of an adopted change.
 */
function matchItems(ctx: SubCtx) {
  const { p, sub, terms, pending } = ctx;
  // The items must be what we sold: the plan's price, and packs at the pack price. Once the next
  // term began they are the planned change's, which then becomes the plan.
  const all = (sub.items?.data ?? []) as Record<string, any>[];
  const items = all.filter((i) => !isAddonItem(i));
  let found = sold(items, p.currency, { amount: terms.amount, interval: terms.interval, extraCents: terms.extraCents });
  const next = pending
    ? sold(items, p.currency, {
        amount: pending.amountCents,
        interval: pending.interval,
        extraCents: pending.extraCents,
      })
    : null;
  let adopted: Record<string, number> | null = null;
  const newTerm = pending && Number(sub.current_period_start) >= Date.parse(pending.from) / 1000;
  if (
    pending &&
    next?.packs === pending.extraPacks &&
    (!found || found.packs !== next.packs || newTerm || !providerId(sub.schedule))
  ) {
    terms.plan = pending.plan;
    terms.interval = pending.interval;
    terms.amount = pending.amountCents;
    terms.extraCents = pending.extraCents;
    found = next;
    adopted = pending.addonUnits ?? {};
    ctx.pending = null;
  }
  if (!found) throw new StripeError(502, "subscription price mismatch");
  terms.packs = found.packs;
  return { all, adopted };
}

/**
 * Add-on items (ADR 0415): each names its row; its price is the row's (or the new term's). An
 * item gone from Stripe ends its row: the term it was cancelled for has ended.
 */
async function syncAddonRows(ctx: SubCtx, all: Record<string, any>[], adopted: Record<string, number> | null) {
  const { tx, p } = ctx;
  const { interval } = ctx.terms;
  const rows = await tx<
    AddonItemRow[]
  >`select * from organisation_subscription_addons where subscription_id = ${p.id} and status in ('active', 'ending')`;
  for (const i of all.filter(isAddonItem)) {
    const row = rows.find((r) => r.id === i.metadata?.academy_addon_item);
    const unit = row ? (adopted?.[row.id] ?? row.unitCents) : null;
    if (
      !row ||
      i.price?.unit_amount !== unit ||
      i.price?.recurring?.interval !== interval ||
      i.price?.currency !== p.currency
    )
      throw new StripeError(502, "subscription add-on mismatch");
    await tx`update organisation_subscription_addons set stripe_item_id = ${String(i.id)}, unit_cents = ${unit}, interval = ${interval} where id = ${row.id}`;
  }
  const inStripe = new Set(all.filter(isAddonItem).map((i) => String(i.metadata?.academy_addon_item)));
  for (const r of rows.filter((x) => !inStripe.has(x.id)))
    await tx`update organisation_subscription_addons set status = 'ended', ended_at = now() where id = ${r.id}`;
}

/** The subscription's schedule, status and period as the row keeps them. */
function takeState(ctx: SubCtx): void {
  const { sub } = ctx;
  // A schedule someone released (or Stripe finished) leaves no change waiting.
  ctx.scheduleId = providerId(sub.schedule);
  if (!ctx.scheduleId) ctx.pending = null;
  ctx.status = statusOf(sub);
  ctx.subStatus = String(sub.status);
  ctx.cancelAtPeriodEnd = sub.cancel_at_period_end === true;
  ctx.periodEnd = seconds(sub.cancel_at) ?? seconds(sub.current_period_end);
  ctx.startedAt = seconds(sub.start_date) ?? ctx.startedAt;
}

/** Writes what was read back into the row, in one statement. */
async function writeRow(ctx: ReconcileCtx): Promise<void> {
  const { tx, p, session, subId, status, subStatus, cancelAtPeriodEnd, periodEnd, startedAt, pending, scheduleId } =
    ctx;
  const { plan, interval, amount, packs, extraCents } = ctx.terms;
  await tx`update organisation_subscriptions set status = ${status}, subscription_status = ${subStatus}, subscription_id = ${subId},
    customer_id = ${providerId(session.customer)}, checkout_url = ${session.status === "open" ? p.checkoutUrl : null},
    plan = ${plan}, interval = ${interval}, amount_cents = ${amount}, extra_packs = ${packs}, extra_cents = ${extraCents},
    cancel_at_period_end = ${cancelAtPeriodEnd}, period_end = ${periodEnd}, started_at = ${startedAt},
    pending_change = ${pending ? tx.json(pending as never) : null}, schedule_id = ${scheduleId},
    checkout_request = case when ${session.status !== "open"} then '{}'::jsonb else checkout_request end,
    synced_at = now(), sync_error = false where id = ${p.id}`;
}

/** Opens Stripe's billing portal for the organisation's customer. */
async function openPortal(ctx: ReconcileCtx): Promise<{ url: string }> {
  const { p, deps, cfg, session } = ctx;
  const customer = providerId(session.customer);
  if (!customer) throw new PlanRefusal("plan_not_subscribed", "there is no subscription to manage yet");
  const configuration = await offerStripe(
    cfg,
    "POST",
    "billing_portal/configurations",
    {
      business_profile: { headline: "Academy" },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        customer_update: { enabled: true, allowed_updates: ["address", "tax_id", "name", "email"] },
      },
    },
    `org-portal-${p.stripeAccount ?? "server"}-${p.stripeLive}-v1`,
  );
  const portal = await offerStripe(cfg, "POST", "billing_portal/sessions", {
    customer,
    configuration: configuration.id,
    return_url: `${deps.config.webUrl}/admin/plan`,
  });
  const url = httpsUrl(portal.url);
  if (!url) throw new StripeError(502, "invalid portal URL");
  return { url };
}

/** An ended or expired plan ends its add-ons too, also lab nodes only booked: they count against the node limit. */
async function endAddons(tx: Tx, subscriptionId: string): Promise<void> {
  await tx`update organisation_subscription_addons set status = 'ended', ended_at = now() where subscription_id = ${subscriptionId} and status <> 'ended'`;
}

/** Apply the pending unit or the requested action only after checking the provider subscription's ownership. */
async function reconcileSubscription(sc: SubCtx) {
  const { p, session, opts, erasing } = sc;
  if (sc.sub.metadata?.academy_org_plan !== p.id || providerId(sc.sub.customer) !== providerId(session.customer))
    throw new StripeError(502, "subscription binding mismatch");
  if (
    !erasing &&
    !opts.cancel &&
    !opts.withdrawChange &&
    !opts.change &&
    !["canceled", "incomplete_expired"].includes(sc.sub.status)
  )
    await guardPendingAddons(sc);
  await applyAction(sc);
  const pending = sc.pending;
  const { all, adopted } = matchItems(sc);
  if (pending && adopted) await endConfirmedAddons(sc, pending, all);
  await syncAddonRows(sc, all, adopted);
  takeState(sc);
}

/** Reads Stripe back (row locked); optionally cancels, resumes, changes the plan or opens the portal. */
export async function reconcileOrg(
  tx: Tx,
  p: OrgSubRow,
  deps: OrgDeps,
  opts: ReconcileOpts = {},
): Promise<{ url: string | null }> {
  const cfg = platformStripe(deps.config);
  if (!cfg) throw new HttpError(409, "plan_unavailable", "the platform's Stripe account isn't connected");
  const erasing = p.tenantId === null;
  // No Checkout stored for it: nothing at Stripe to read or end (a deleted organisation's row too), only its add-ons.
  if (!p.checkoutId) {
    await endAddons(tx, p.id);
    await tx`update organisation_subscriptions set status = 'expired', synced_at = now(), sync_error = false where id = ${p.id}`;
    return { url: null };
  }
  const session = await readSession(cfg, p, p.checkoutId, erasing);
  const subId = providerId(session.subscription);
  if (p.subscriptionId && subId !== p.subscriptionId) throw new StripeError(502, "subscription binding mismatch");
  const ctx: ReconcileCtx = {
    tx,
    p,
    deps,
    cfg,
    opts,
    erasing,
    session,
    subId,
    status: session.status === "expired" ? "expired" : "pending",
    subStatus: null,
    cancelAtPeriodEnd: false,
    periodEnd: null,
    startedAt: p.startedAt,
    terms: { plan: p.plan, interval: p.interval, amount: p.amountCents, packs: p.extraPacks, extraCents: p.extraCents },
    pending: p.pendingChange,
    scheduleId: p.scheduleId,
  };
  if (subId) {
    // The subscription's steps work on this same ctx, which the row is written from below.
    const sc: SubCtx = Object.assign(ctx, { subId, sub: await read({ cfg, subId }) });
    await reconcileSubscription(sc);
  }
  if (erasing && ctx.status !== "expired") ctx.status = "ended";
  if (ctx.status === "ended" || ctx.status === "expired") await endAddons(tx, p.id);
  await writeRow(ctx);
  if (opts.portal && !erasing) return openPortal(ctx);
  return { url: session.status === "open" ? p.checkoutUrl : null };
}
