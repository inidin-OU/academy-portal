/**
 * A purchase reconciled under its row lock: Mollie's go to offers/mollie-reconcile.ts; Stripe's Checkout is read and
 * checked here, its outcome decided in stripe-outcome.ts, then stored, audited and the billing portal opened.
 */
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Config } from "../../../config.js";
import type { Tx } from "../../../db/client.js";
import { audit } from "../../../compliance/audit.js";
import { offerStripe, providerId } from "../../../payments/offers-stripe.js";
import { StripeError, type StripeConfig } from "../../../payments/stripe.js";
import type { Buyer } from "../../../payments/marketplace-invoices.js";
import { merchant } from "./merchant.js";
import { reconcileMolliePurchase } from "./mollie-reconcile.js";
import type { OfferDeps, OfferRow, PurchaseRow } from "./rows.js";
import { documentUrl, encoded, ensureCheckout } from "./stripe-payment.js";
import {
  checkoutOutcome,
  subscriptionOutcome,
  type ReconcileOptions,
  type StripeRun,
  type StripeOutcome,
} from "./stripe-outcome.js";

/**
 * Reads the Checkout and checks it belongs to the purchase in the offer's mode; binds the purchase to its
 * subscription and customer; while erasing, an open Checkout is expired first.
 */
async function readCheckout(p: PurchaseRow, cfg: StripeConfig, snapshot: CourseOfferSnapshot, erasing: boolean) {
  let session = await offerStripe(cfg, "GET", `checkout/sessions/${encoded(p.checkoutId!)}`, {
    expand: ["payment_intent.latest_charge", "invoice"],
  });
  if (session.metadata?.academy_offer_purchase !== p.id || session.metadata?.tenant_id !== p.tenantId)
    throw new StripeError(502, "Checkout purchase binding mismatch");
  if (session.mode !== (snapshot.interval === "once" ? "payment" : "subscription"))
    throw new StripeError(502, "Checkout mode mismatch");
  const subId = providerId(session.subscription);
  if (p.subscriptionId && subId !== p.subscriptionId) throw new StripeError(502, "subscription binding mismatch");
  p.subscriptionId = subId;
  p.customerId = providerId(session.customer);
  if (erasing && session.status === "open") {
    session = await offerStripe(
      cfg,
      "POST",
      `checkout/sessions/${encoded(p.checkoutId!)}/expire`,
      {},
      `expire-offer-${p.id}`,
    );
  }
  return session;
}

/** A refund event's payment intent read again; its payment marked refunded when Stripe says so. */
async function checkRefund(tx: Tx, p: PurchaseRow, cfg: StripeConfig, refundIntent: string) {
  const pi = await offerStripe(cfg, "GET", `payment_intents/${encoded(refundIntent)}`, {
    expand: ["latest_charge"],
  });
  if (pi.latest_charge?.refunded === true)
    await tx`update course_offer_payments set refunded = true
      where purchase_id = ${p.id} and payment_intent_id = ${refundIntent}`;
}

/** The audit entry of a reconciliation that changed the purchase's status, its end at period end or its access. */
async function auditChange(tx: Tx, p: PurchaseRow, outcome: StripeOutcome, until: Date | null | undefined) {
  const { status, subscriptionStatus, cancelAtPeriodEnd } = outcome;
  if (status !== p.status || cancelAtPeriodEnd !== p.cancelAtPeriodEnd || until?.getTime() !== p.accessUntil?.getTime())
    await audit(tx, {
      tenantId: p.tenantId,
      actorId: p.userId,
      action: "course_offer.reconciled",
      target: `course-offer-purchase:${p.id}`,
      details: { status, subscriptionStatus, cancelAtPeriodEnd, accessUntil: until?.toISOString() ?? null },
    });
}

/**
 * Stores the outcome with the access its unrefunded payments give: a single purchase without one is refunded, an
 * erasure ends it and drops the document links; the Checkout is dropped when erasing or once it is no longer open.
 * Audited when something changed.
 */
async function finishPurchase(
  run: Omit<StripeRun, "session"> & { session: StripeRun["session"] | null },
  outcome: StripeOutcome,
  subId: string | null,
) {
  const { tx, p, snapshot, session, erasing } = run;
  const { subscriptionStatus, cancelAtPeriodEnd } = outcome;
  let { status } = outcome;
  const [paid] = await tx<{ until: Date | null; n: number }[]>`select max(period_end) as until,count(*)::int as n
    from course_offer_payments where purchase_id = ${p.id} and not refunded`;
  if (snapshot.interval === "once" && status === "active" && !paid?.n) status = "refunded";
  if (erasing) status = "cancelled";
  if (erasing) await tx`update course_offer_payments set document_url = null where purchase_id = ${p.id}`;
  await tx`update course_offer_purchases set status = ${status}, subscription_id = ${subId}, customer_id = ${p.customerId},
    subscription_status = ${subscriptionStatus}, cancel_at_period_end = ${cancelAtPeriodEnd}, access_until = ${paid?.until ?? null},
    checkout_url = case when ${erasing} then null else checkout_url end,
    cancel_requested = false, sync_error = false, synced_at = now(),
    checkout_request = case when ${erasing || session?.status !== "open"} then '{}'::jsonb else checkout_request end
    where id = ${p.id}`;
  await auditChange(tx, p, { status, subscriptionStatus, cancelAtPeriodEnd }, paid?.until);
}

/** Stripe's billing portal for the purchase's customer, configured once per account, back to the purchases page. */
async function stripePortal(cfg: StripeConfig, p: PurchaseRow, config: Config) {
  const configuration = await offerStripe(
    cfg,
    "POST",
    "billing_portal/configurations",
    {
      business_profile: { headline: "Academy" },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: "at_period_end" },
      },
    },
    `course-offer-portal-${p.stripeAccount}-${p.stripeLive}-v1`,
  );
  const portal = await offerStripe(cfg, "POST", "billing_portal/sessions", {
    customer: p.customerId,
    configuration: configuration.id,
    return_url: `${config.webUrl}/purchases`,
  });
  if (!documentUrl(portal.url)) throw new StripeError(502, "invalid portal URL");
  return String(portal.url);
}

/** Row lock encompasses the provider reads: an older event can never overwrite a newer reconciliation. */
export async function reconcilePurchase(
  tx: Tx,
  p: PurchaseRow,
  deps: OfferDeps,
  opts: ReconcileOptions = {},
): Promise<{ url: string | null; buyer?: Buyer | null }> {
  if (p.paymentProvider === "mollie") return reconcileMolliePurchase(tx, p, deps, opts);
  const cfg = await merchant(tx, p.tenantId, deps, p);
  const [offer] = await tx<OfferRow[]>`select * from course_offers where id = ${p.offerId}`;
  if (!offer) throw new StripeError(502, "purchase offer missing");
  const snapshot = offer.snapshot;
  const erasing = p.cancelRequested || p.userId === null || (!p.checkoutId && p.status === "cancelled");
  if (!erasing) await ensureCheckout(tx, p, cfg);
  const session = p.checkoutId ? await readCheckout(p, cfg, snapshot, erasing) : null;
  const subId = p.subscriptionId;
  const run = { tx, p, cfg, snapshot, erasing, opts };
  let outcome: StripeOutcome = {
    status: session?.status === "expired" ? "expired" : "pending",
    subscriptionStatus: null,
    cancelAtPeriodEnd: false,
  };
  if (snapshot.interval !== "once" && subId) outcome = await subscriptionOutcome(run, subId);
  else if (session) outcome.status = await checkoutOutcome({ ...run, session }, outcome.status);
  if (opts.refundIntent) await checkRefund(tx, p, cfg, opts.refundIntent);
  await finishPurchase({ ...run, session }, outcome, subId);
  if (opts.portal && p.customerId && !erasing) return { url: await stripePortal(cfg, p, deps.config) };
  return { url: erasing ? null : p.checkoutUrl };
}
