/**
 * A Mollie purchase read back under its row lock: nothing to pay, the first payment's outcome, the subscription on
 * its mandate (offers/mollie-subscription.ts), then the access its unrefunded payments give, stored and audited.
 */
import type { Tx } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { accessTokenOf } from "../../../payments/marketplace-mollie.js";
import type { Buyer } from "../../../payments/marketplace-invoices.js";
import { buyerOfPayment, centsOf, MollieError } from "../../../payments/mollie.js";
import { readFirstPayment } from "./mollie-first-payment.js";
import { ensureMollieCheckout } from "./mollie-checkout.js";
import {
  addInterval,
  amountFor,
  FREE,
  paymentTime,
  recordPayment,
  refundedOf,
  reversedCentsOf,
  type MollieObject,
  type MollieOfferDeps,
} from "./mollie-shared.js";
import { mollieSubscriptionSteps, type MollieCall, type MollieRun, type MollieState } from "./mollie-subscription.js";
import type { OfferRow, PurchaseRow } from "./rows.js";

/** A voucher for all of a bundle: nothing to pay, an invoice of 0. */
async function freeBundle(run: MollieRun, state: MollieState) {
  const { tx, p, currency, user } = run;
  state.status = "active";
  await recordPayment(tx, p, currency, {
    id: p.checkoutId!,
    amountCents: 0,
    paidAt: p.createdAt,
    refunded: false,
    reversedCents: 0,
    start: null,
    end: null,
  });
  state.buyer = { name: user?.name ?? null, email: user?.email ?? null, address: null, country: null, vatId: null };
}

/** A paid first payment: its price checked, its buyer, stored with its period; a subscription's steps follow. */
async function paidFirst(run: MollieRun, state: MollieState, call: MollieCall, first: MollieObject) {
  const { tx, p, s, currency, user } = run;
  if (String(first.amount?.currency).toLowerCase() !== currency || centsOf(first.amount) !== amountFor(p, s, 0))
    throw new MollieError(502, "payment price mismatch");
  state.buyer = buyerOfPayment(first, user?.email ?? null);
  if (!state.buyer.name && user?.name) state.buyer.name = user.name;
  const paidAt = paymentTime(first);
  const firstEnd = s.interval === "once" ? null : addInterval(paidAt, s.interval, 1);
  await recordPayment(tx, p, currency, {
    id: String(first.id),
    amountCents: centsOf(first.amount),
    paidAt,
    refunded: refundedOf(first),
    reversedCents: reversedCentsOf(first),
    start: firstEnd ? paidAt : null,
    end: firstEnd,
  });
  state.status = "active";
  if (s.interval !== "once")
    await mollieSubscriptionSteps(run, state, call, { first, paidAt, firstEnd: firstEnd!, interval: s.interval });
}

/** The first payment read with the organisation's token and checked against the purchase; its outcome. */
async function firstPaymentOutcome(run: MollieRun, state: MollieState) {
  const { p, deps } = run;
  const cfg = deps.config.mollie;
  if (!cfg) throw new MollieError(503, "the platform has no Mollie account");
  const token = await accessTokenOf(deps, p.tenantId);
  const testmode = !p.stripeLive;
  const first = await readFirstPayment(p, { cfg, token, testmode }, Boolean(run.erasing || run.opts.cancel));
  if (first.status === "paid") await paidFirst(run, state, { cfg, token, testmode }, first);
  else if (first.status === "failed") state.status = "failed";
  else if (first.status === "canceled" && (run.opts.cancel || p.status === "cancelled")) state.status = "cancelled";
  else if (["expired", "canceled"].includes(String(first.status))) state.status = "expired";
}

/** The audit entry of a reconciliation that changed the purchase's status, its end at period end or its access. */
async function auditMollieChange(
  tx: Tx,
  p: PurchaseRow,
  outcome: Pick<MollieState, "status" | "subscriptionStatus"> & { cancelAtPeriodEnd: boolean },
  until: Date | null | undefined,
) {
  const { status, subscriptionStatus, cancelAtPeriodEnd } = outcome;
  if (status !== p.status || cancelAtPeriodEnd !== p.cancelAtPeriodEnd || until?.getTime() !== p.accessUntil?.getTime())
    await audit(tx, {
      tenantId: p.tenantId,
      actorId: p.userId,
      action: "course_offer.reconciled",
      target: `course-offer-purchase:${p.id}`,
      details: {
        provider: "mollie",
        status,
        subscriptionStatus,
        cancelAtPeriodEnd,
        accessUntil: until?.toISOString() ?? null,
      },
    });
}

/** Ended at Mollie: the paid period stays usable, then the purchase is over. */
const endedAtMollie = (run: MollieRun, state: MollieState, until: Date | null | undefined) =>
  state.status === "active" &&
  run.s.interval !== "once" &&
  !state.running &&
  !!run.p.subscriptionId &&
  (!until || until.getTime() <= Date.now());

/** Stores the outcome with the access its unrefunded payments give; an erasure ends it and drops the Checkout. */
async function finishMolliePurchase(run: MollieRun, state: MollieState) {
  const { tx, p, s, erasing } = run;
  const { subscriptionStatus } = state;
  const [paid] = await tx<{ until: Date | null; n: number }[]>`select max(period_end) as until, count(*)::int as n
    from course_offer_payments where purchase_id = ${p.id} and not refunded`;
  if (state.status === "active" && !paid?.n) state.status = "refunded";
  if (endedAtMollie(run, state, paid?.until)) state.status = "cancelled";
  if (erasing) state.status = "cancelled";
  const { status } = state;
  const clearCheckout = erasing || status === "cancelled";
  const cancelAtPeriodEnd = s.interval !== "once" && !!p.subscriptionId && !state.running && status === "active";
  await tx`update course_offer_purchases set status = ${status}, subscription_id = ${p.subscriptionId}, customer_id = ${p.customerId},
    subscription_status = ${subscriptionStatus}, cancel_at_period_end = ${cancelAtPeriodEnd}, access_until = ${paid?.until ?? null},
    checkout_url = case when ${clearCheckout} then null else checkout_url end,
    checkout_request = case when ${clearCheckout} then '{}'::jsonb else checkout_request end,
    cancel_requested = false, sync_error = false, synced_at = now()
    where id = ${p.id}`;
  await auditMollieChange(tx, p, { status, subscriptionStatus, cancelAtPeriodEnd }, paid?.until);
}

/**
 * Reads a Mollie purchase back under its row lock and stores what it says: the first payment, the
 * subscription made on its mandate, every payment of it with its period, refunds and chargebacks.
 * With `cancel` (or the buyer's erasure) the subscription ends at Mollie: nothing more is charged,
 * the paid period stays. Returns the buyer for the invoices, issued after the transaction.
 */
export async function reconcileMolliePurchase(
  tx: Tx,
  p: PurchaseRow,
  deps: MollieOfferDeps,
  opts: { cancel?: boolean; portal?: boolean } = {},
): Promise<{ url: string | null; buyer: Buyer | null }> {
  if (opts.portal)
    throw new HttpError(
      409,
      "billing_portal_unavailable",
      "Mollie has no billing portal; the invoices are listed with the purchase",
    );
  const [offer] = await tx<OfferRow[]>`select * from course_offers where id = ${p.offerId}`;
  if (!offer) throw new MollieError(502, "purchase offer missing");
  const s = offer.snapshot;
  const currency = s.currency;
  const erasing = p.cancelRequested || p.userId === null;
  // A fully discounted bundle can recover its local reference. Only checkout may create a provider payment.
  if (!p.checkoutId && !erasing && !opts.cancel && p.status !== "cancelled" && p.checkoutRequest.amountCents === 0)
    await ensureMollieCheckout(tx, deps, p);
  const [user] = p.userId
    ? await tx<{ name: string | null; email: string }[]>`select name, email from users where id = ${p.userId}`
    : [];
  const run: MollieRun = { tx, p, deps, s, currency, erasing, opts, user };
  const state: MollieState = {
    status: "pending",
    subscriptionStatus: p.subscriptionStatus,
    buyer: null,
    running: false,
  };

  if (!p.checkoutId) state.status = erasing || opts.cancel || p.status === "cancelled" ? "cancelled" : p.status;
  else if (p.checkoutId.startsWith(FREE)) await freeBundle(run, state);
  else await firstPaymentOutcome(run, state);

  await finishMolliePurchase(run, state);
  return { url: erasing || state.status === "cancelled" ? null : p.checkoutUrl, buyer: state.buyer };
}
