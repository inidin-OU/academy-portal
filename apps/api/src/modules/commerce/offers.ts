/**
 * Course offers sold with the organisation's own Stripe (ADR 0065) or Mollie account (ADR 0270): a purchase read
 * again from its provider on events, by the sweep and on the buyer's actions.
 *
 * The parts are in offers/: the rows and dependencies (rows.ts), who takes the money (merchant.ts), the Stripe
 * reconciliation (stripe-reconcile.ts, its decisions in stripe-outcome.ts, its payments in stripe-payment.ts), the
 * purchase lists (purchase-views.ts); Mollie's side is behind offers-mollie.ts. This file is what the rest imports,
 * with the refresh of one purchase, Stripe's events and the sweep.
 */
import { withTenant } from "../../db/client.js";
import { providerId } from "../../payments/offers-stripe.js";
import type { StripeEvent } from "../../payments/stripe.js";
import { confirmOfferPurchase } from "./confirmation.js";
import { invoiceMolliePurchase } from "./offers-mollie.js";
import type { OfferDeps, PurchaseRow } from "./offers/rows.js";
import { reconcilePurchase } from "./offers/stripe-reconcile.js";
import { failedWith, warnIgnored } from "../../logging/ignored.js";

export type { OfferDeps, OfferRow, PurchaseRow } from "./offers/rows.js";
export { offerView, offeredCoursesAvailable } from "./offers/rows.js";
export { merchant, sellingProvider, assertOfferAccountChange } from "./offers/merchant.js";
export { ensureCheckout } from "./offers/stripe-payment.js";
export { reconcilePurchase } from "./offers/stripe-reconcile.js";
export { purchaseViews } from "./offers/purchase-views.js";

/**
 * Reconciles one purchase in its own transaction; Mollie's invoices and the purchase confirmation follow it.
 * A failure marks the purchase for the next sweep and is thrown again.
 */
export async function refreshPurchase(
  deps: OfferDeps,
  tenantId: string,
  id: string,
  opts: Parameters<typeof reconcilePurchase>[3] = {},
) {
  try {
    const result = await withTenant(deps.sql, { tenantId }, async (tx) => {
      const [p] = await tx<PurchaseRow[]>`select * from course_offer_purchases where id = ${id} for update`;
      if (!p) return null;
      return reconcilePurchase(tx, p, deps, opts);
    });
    // Academy's invoices for what Mollie took, once the payments are stored (ADR 0270).
    if (result?.buyer !== undefined)
      await invoiceMolliePurchase(deps.sql, tenantId, id, result.buyer).catch(
        failedWith(
          "commerce.mollie-invoice",
          "Academy's invoice for a Mollie payment couldn't be made: the next check of the purchase tries again",
          undefined,
          { fields: { purchase: id } },
        ),
      );
    // Sent once per purchase (confirmed_at), whichever event or sweep first sees it active.
    if (deps.mailer) {
      const { mailer } = deps;
      await confirmOfferPurchase({ ...deps, mailer }, tenantId, id).catch(
        warnIgnored(
          "commerce.purchase-mail",
          "a purchase's confirmation mail couldn't be sent: the next check of the purchase tries again",
        ),
      );
    }
    return result;
  } catch (err) {
    await withTenant(
      deps.sql,
      { tenantId },
      (tx) => tx`update course_offer_purchases set sync_error = true, synced_at = now() where id = ${id}`,
    );
    throw err;
  }
}

/** Existing raw-body signature verification calls this before the legacy single-item handler. */
export async function applyOfferEvent(
  deps: OfferDeps,
  event: StripeEvent,
  scope: { tenantId: string } | "server",
): Promise<string | null> {
  if (scope === "server") return null; // These products always belong to the organisation's own Stripe.
  const obj = event.data.object;
  const objectId = providerId(obj);
  const isCheckout = event.type.startsWith("checkout.session.");
  const isSubscription = event.type.startsWith("customer.subscription.");
  const isInvoice = event.type.startsWith("invoice.");
  const intent = event.type === "charge.refunded" ? providerId(obj.payment_intent) : null;
  const parent = obj.parent as { subscription_details?: { subscription?: unknown } } | undefined;
  const sub = isSubscription
    ? objectId
    : isInvoice
      ? (providerId(obj.subscription) ?? providerId(parent?.subscription_details?.subscription))
      : null;
  if (!isCheckout && !sub && !intent) return null;
  const [p] = await withTenant(
    deps.sql,
    scope,
    (tx) => tx<{ id: string }[]>`select distinct p.id from course_offer_purchases p
    left join course_offer_payments x on x.purchase_id = p.id
    where (${isCheckout} and p.checkout_id = ${objectId}) or (${sub}::text is not null and p.subscription_id = ${sub})
      or (${intent}::text is not null and x.payment_intent_id = ${intent})`,
  );
  if (!p) return null; // Early events are recovered by the durable pending-purchase sweep.
  await refreshPurchase(deps, scope.tenantId, p.id, intent ? { refundIntent: intent } : {});
  return "course offer reconciled";
}

/** The billing job's sweep: due purchases (cancellations first) read again, 30 at a time; a failure is logged. */
export async function sweepCourseOffers(deps: OfferDeps, log: { error(obj: unknown, msg: string): void }) {
  const due = await deps.sql<{ id: string; tenantId: string }[]>`select id,tenant_id from course_offer_purchases
    where (status in ('pending','active') or cancel_requested
      or (payment_provider = 'mollie' and status = 'refunded' and subscription_id is not null
        and subscription_status in ('active','pending')))
      and synced_at < now() - interval '10 minutes'
    order by cancel_requested desc,synced_at,id limit 30`;
  for (const p of due) {
    try {
      await refreshPurchase(deps, p.tenantId, p.id);
    } catch {
      log.error({ purchaseId: p.id }, "course offer reconciliation failed");
    }
  }
}
