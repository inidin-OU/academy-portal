/**
 * What a Stripe purchase's Checkout and subscription say it is now: the subscription's state (ended, cancelled at
 * period end or still running, with its latest paid invoice), or a single purchase's one outcome. Its own part, as
 * the decisions of the Stripe reconciliation, apart from reading the Checkout and storing the result.
 */
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { offerStripe, providerId } from "../../../payments/offers-stripe.js";
import { StripeError, type StripeConfig } from "../../../payments/stripe.js";
import type { PurchaseRow } from "./rows.js";
import { encoded, recordPayment, type StripeObject } from "./stripe-payment.js";

/** What a reconciliation is asked to do besides reading: cancel at period end, open the billing portal, a refund. */
export interface ReconcileOptions {
  cancel?: boolean;
  portal?: boolean;
  refundIntent?: string;
}

/** One Stripe reconciliation's state: the locked row, the account, the offer's terms and the Checkout as read. */
export interface StripeRun {
  tx: Tx;
  p: PurchaseRow;
  cfg: StripeConfig;
  snapshot: CourseOfferSnapshot;
  session: StripeObject;
  erasing: boolean;
  opts: ReconcileOptions;
}

/** The purchase's state as Stripe gives it: from the subscription, or from the Checkout of a single purchase. */
export interface StripeOutcome {
  status: PurchaseRow["status"];
  subscriptionStatus: string | null;
  cancelAtPeriodEnd: boolean;
}

/** Past due may use the already paid period, never a newly unpaid period; a paused subscription has ended. */
const stateOf = (subscriptionStatus: string, sub: StripeObject): PurchaseRow["status"] =>
  ["active", "past_due"].includes(subscriptionStatus) && !sub.pause_collection
    ? "active"
    : ["canceled", "unpaid", "incomplete_expired", "paused"].includes(subscriptionStatus) || !!sub.pause_collection
      ? "cancelled"
      : "pending";

/**
 * Reads the purchase's subscription: ended at once when erasing, set to end at period end when cancelling, checked
 * against the purchase, and its latest paid invoice recorded unless erasing, cancelling or opening the portal.
 */
export async function subscriptionOutcome(run: Omit<StripeRun, "session">, subId: string): Promise<StripeOutcome> {
  const { tx, p, cfg, snapshot, erasing, opts } = run;
  const readSubscription = () =>
    offerStripe(cfg, "GET", `subscriptions/${encoded(subId)}`, {
      expand: ["latest_invoice.payment_intent.latest_charge"],
    });
  let sub = await readSubscription();
  if (erasing && !["canceled", "incomplete_expired"].includes(sub.status)) {
    await offerStripe(cfg, "DELETE", `subscriptions/${encoded(subId)}`);
    sub = await readSubscription();
  } else if (opts.cancel && !sub.cancel_at_period_end && !["canceled", "incomplete_expired"].includes(sub.status)) {
    // Setting a boolean is idempotent. A permanent key would suppress a later re-cancellation
    // after the buyer resumed the subscription in Stripe's portal.
    await offerStripe(cfg, "POST", `subscriptions/${encoded(subId)}`, { cancel_at_period_end: true });
    sub = await readSubscription();
  }
  if (
    sub.metadata?.academy_offer_purchase !== p.id ||
    sub.metadata?.tenant_id !== p.tenantId ||
    providerId(sub.customer) !== p.customerId
  )
    throw new StripeError(502, "subscription purchase binding mismatch");
  const subscriptionStatus = String(sub.status);
  const cancelAtPeriodEnd = sub.cancel_at_period_end === true;
  // Billing management and erasure must remain possible even if a newly paid invoice cannot be validated.
  if (!erasing && !opts.cancel && !opts.portal && sub.latest_invoice && typeof sub.latest_invoice === "object")
    await recordPayment(tx, p, sub.latest_invoice, snapshot.interval, snapshot);
  return { status: stateOf(subscriptionStatus, sub), subscriptionStatus, cancelAtPeriodEnd };
}

/** A voucher for all of it (ADR 0223): Stripe took no payment and issued an invoice of 0. */
async function freeVoucherPayment(run: StripeRun): Promise<PurchaseRow["status"]> {
  const { tx, p, snapshot, session } = run;
  if (session.currency !== snapshot.currency || session.amount_total !== 0 || p.discountCents < snapshot.amountCents)
    throw new StripeError(502, "Checkout price mismatch");
  const invoice = session.invoice && typeof session.invoice === "object" ? session.invoice : {};
  await recordPayment(
    tx,
    p,
    {
      ...invoice,
      id: providerId(session.invoice) ?? String(session.id),
      status: "paid",
      currency: session.currency,
      amount_paid: 0,
      payment_intent: null,
      hosted_invoice_url: invoice.hosted_invoice_url ?? null,
    },
    "once",
    snapshot,
  );
  return "active";
}

/** A paid single purchase: the price after its voucher, the expanded payment, refunded or active. */
async function paidOncePayment(run: StripeRun): Promise<PurchaseRow["status"]> {
  const { tx, p, snapshot, session } = run;
  if (session.currency !== snapshot.currency || session.amount_total !== snapshot.amountCents - p.discountCents)
    throw new StripeError(502, "Checkout price mismatch");
  const pi = session.payment_intent;
  if (!pi || typeof pi !== "object" || !pi.latest_charge || typeof pi.latest_charge !== "object")
    throw new StripeError(502, "payment not expanded");
  const status = pi.latest_charge.refunded === true ? "refunded" : "active";
  const invoice = session.invoice && typeof session.invoice === "object" ? session.invoice : {};
  await recordPayment(
    tx,
    p,
    {
      ...invoice,
      id: providerId(session.invoice) ?? pi.id,
      status: "paid",
      currency: session.currency,
      amount_paid: session.amount_total,
      payment_intent: pi,
      hosted_invoice_url: invoice.hosted_invoice_url ?? pi.latest_charge.receipt_url,
    },
    "once",
    snapshot,
  );
  return status;
}

/**
 * A single purchase's outcome from its Checkout, the first that applies in this order: failed, nothing to pay
 * (a voucher for all of it), paid; otherwise `status` stays. A recurring offer without a subscription keeps it too.
 */
export async function checkoutOutcome(run: StripeRun, status: PurchaseRow["status"]): Promise<PurchaseRow["status"]> {
  const { snapshot, session } = run;
  if (snapshot.interval !== "once") return status;
  if (
    session.status === "complete" &&
    session.payment_status !== "paid" &&
    ["requires_payment_method", "canceled"].includes(session.payment_intent?.status)
  )
    return "failed";
  if (session.status === "complete" && session.payment_status === "no_payment_required") return freeVoucherPayment(run);
  if (session.payment_status === "paid") return paidOncePayment(run);
  return status;
}
