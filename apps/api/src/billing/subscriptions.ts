/**
 * An organisation's plan bought in the platform's Stripe account (ADR 0098): net prices (B2B), the
 * buyer's VAT ID collected for reverse charge, an item for the plan and one for packs of 100 more
 * learners. Plan changes update the subscription with prorations; cancelling ends it with the paid
 * period. As for Premium (ADR 0089), every state is read back from Stripe; webhooks only say what to read.
 *
 * The parts are in subscriptions/: the shared types and helpers (shared.ts), the Stripe account and products
 * (products.ts), buying a plan (checkout.ts), reading it back (reconcile.ts, context.ts) and changing it
 * (plan-change.ts, plan-upgrade.ts). This file is what the rest imports, with the entry points that run a
 * reconciliation in its own transaction.
 */
import type { OrganisationSubscriptionStatus } from "@academy/contracts";
import { providerId } from "../payments/offers-stripe.js";
import type { StripeEvent } from "../payments/stripe.js";
import { reconcileOrg } from "./subscriptions/reconcile.js";
import {
  PlanRefusal,
  platformStripe,
  type OrgDeps,
  type OrgSubRow,
  type ReconcileOpts,
} from "./subscriptions/shared.js";

export {
  addonProductOf,
  addonUnit,
  currentOrgSubscription,
  isAddonItem,
  orgSubscriptionView,
  type OrgDeps,
  type OrgSubRow,
  type PlanAddonChoice,
  type ReconcileOpts,
} from "./subscriptions/shared.js";
export { ensureProduct, planCoupon, stripeAccountId } from "./subscriptions/products.js";
export { startOrgCheckout } from "./subscriptions/checkout.js";
export { reconcileOrg } from "./subscriptions/reconcile.js";

const LIVE: OrganisationSubscriptionStatus[] = ["trialing", "active", "past_due"];

/**
 * Reconciles one row in a transaction of its own; a failure marks the row's sync as failed and is thrown on. A
 * refusal of the choice asked for (PlanRefusal) is thrown on without marking it: the sync didn't fail.
 */
export async function refreshOrg(deps: OrgDeps, id: string, opts: ReconcileOpts = {}) {
  try {
    return await deps.sql.begin(async (tx) => {
      const [p] = await tx<OrgSubRow[]>`select * from organisation_subscriptions where id = ${id} for update`;
      return p ? reconcileOrg(tx, p, deps, opts) : null;
    });
  } catch (err) {
    if (!(err instanceof PlanRefusal))
      await deps.sql`update organisation_subscriptions set sync_error = true, synced_at = now() where id = ${id}`;
    throw err;
  }
}

/** The platform account's webhook: events about our Checkouts or subscriptions make us read them back. */
export async function applyOrgEvent(
  deps: OrgDeps,
  event: StripeEvent,
  scope: { tenantId: string } | "server",
): Promise<string | null> {
  if (scope !== "server") return null;
  const obj = event.data.object;
  const id = providerId(obj);
  const parent = obj.parent as { subscription_details?: { subscription?: unknown } } | undefined;
  const sub = event.type.startsWith("customer.subscription.")
    ? id
    : event.type.startsWith("invoice.")
      ? (providerId(obj.subscription) ?? providerId(parent?.subscription_details?.subscription))
      : null;
  const checkout = event.type.startsWith("checkout.session.") ? id : null;
  if (!sub && !checkout) return null;
  const [p] = await deps.sql<
    { id: string }[]
  >`select id from organisation_subscriptions where (${checkout}::text is not null and checkout_id = ${checkout})
    or (${sub}::text is not null and subscription_id = ${sub}) limit 1`;
  if (!p) return null;
  await refreshOrg(deps, p.id);
  return "organisation plan reconciled";
}

/** What Stripe changed without telling us, and subscriptions of deleted organisations. */
export async function sweepOrgSubscriptions(deps: OrgDeps, log: { error(obj: unknown, msg: string): void }) {
  if (!platformStripe(deps.config)) return;
  const due = await deps.sql<{ id: string }[]>`select id from organisation_subscriptions
    where (status = any(${["pending", ...LIVE]}) and synced_at < now() - interval '10 minutes')
       or (tenant_id is null and status not in ('ended', 'expired'))
    order by (tenant_id is null) desc, synced_at limit 30`;
  for (const p of due) {
    try {
      await refreshOrg(deps, p.id);
    } catch (err) {
      log.error({ err, orgSubscription: p.id }, "organisation plan reconciliation failed");
    }
  }
}
