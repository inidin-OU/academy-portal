/**
 * A Mollie course subscription after its first payment: made on the payment's mandate (or found again after an
 * uncertain creation), then read back with every later payment and the period it pays, cancelled where asked and
 * its amount set for a voucher's payments. Its own part, as the recurring half of the Mollie reconciliation.
 */
import type { CourseOfferSnapshot } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import type { Buyer } from "../../../payments/marketplace-invoices.js";
import {
  cancelSubscription,
  centsOf,
  createSubscription,
  findSubscription,
  getSubscription,
  MollieError,
  subscriptionPayments,
  updateSubscriptionAmount,
} from "../../../payments/mollie.js";
import { localDay } from "../../../time/calendar.js";
import {
  addInterval,
  amountFor,
  CHARGE_AHEAD_DAYS,
  DAY,
  metadataOf,
  MOLLIE_TIME_ZONE,
  paymentTime,
  recordPayment,
  refundedOf,
  reversedCentsOf,
  RUNNING,
  webhookUrlOf,
  type MollieCheckoutRequest,
  type MollieObject,
  type MollieOfferDeps,
} from "./mollie-shared.js";
import type { PurchaseRow } from "./rows.js";

/** One Mollie reconciliation's state: the locked row, the offer's terms and currency, and whether erasing. */
export interface MollieRun {
  tx: Tx;
  p: PurchaseRow;
  deps: MollieOfferDeps;
  s: CourseOfferSnapshot;
  currency: string;
  erasing: boolean;
  opts: { cancel?: boolean; portal?: boolean };
  user: { name: string | null; email: string } | undefined;
}

/** What the reconciliation found so far: the purchase's status, the subscription's, the buyer, whether it charges. */
export interface MollieState {
  status: PurchaseRow["status"];
  subscriptionStatus: string | null;
  buyer: Buyer | null;
  running: boolean;
}

/** How Mollie is called for the organisation: the platform's app settings, its token and the purchase's mode. */
export interface MollieCall {
  cfg: NonNullable<MollieOfferDeps["config"]["mollie"]>;
  token: string;
  testmode: boolean;
}

/** The first payment of a subscription as paid: the payment, when it was paid and the first period's end. */
export interface FirstPaid {
  first: MollieObject;
  paidAt: Date;
  firstEnd: Date;
  interval: "month" | "year";
}

/** Finds an earlier subscription; only an unrefunded first payment may create one on its mandate. */
async function ensureMollieSubscription(run: MollieRun, call: MollieCall, paid: FirstPaid) {
  const { tx, p, deps, s, currency } = run;
  const { cfg, token, testmode } = call;
  const { first, firstEnd, interval } = paid;
  const r = p.checkoutRequest as unknown as Partial<MollieCheckoutRequest>;
  const refunded = refundedOf(first);
  if (!first.customerId || first.customerId !== p.customerId || (!refunded && typeof first.mandateId !== "string"))
    throw new MollieError(502, "first payment without the purchase's mandate");
  // Recover a subscription made before a failed local commit, even if its first payment is now refunded.
  const existing = await findSubscription(
    cfg,
    token,
    p.customerId!,
    { key: "academy_offer_purchase", value: p.id },
    testmode,
  );
  if (refunded && !existing) return;
  // Charged a few days ahead of each period; never before today.
  const start = new Date(Math.max(firstEnd.getTime() - CHARGE_AHEAD_DAYS * DAY, Date.now()));
  // After an uncertain creation (Mollie keeps idempotency keys for an hour) the one made before is found by its metadata.
  const sub =
    existing ??
    (await createSubscription(
      cfg,
      token,
      {
        customerId: p.customerId!,
        mandateId: first.mandateId,
        amountCents: amountFor(p, s, 1),
        currency,
        interval: interval === "year" ? "12 months" : "1 month",
        // zone: customer – a date Mollie reads in its own zone (Europe/Amsterdam), as an outside system's date
        // keeps that system's zone (ADR 0535); a UTC day could already be yesterday there
        startDate: localDay(MOLLIE_TIME_ZONE, start),
        description: `${s.title.slice(0, 200)} · ${p.id.slice(0, 8)}`,
        webhookUrl: webhookUrlOf(deps.config, p),
        metadata: metadataOf(p),
        profileId: r.profileId ?? "",
        testmode,
      },
      `course-offer-subscription-${p.id}`,
    ));
  p.subscriptionId = String(sub.id);
  await tx`update course_offer_purchases set subscription_id = ${p.subscriptionId} where id = ${p.id}`;
}

/** Each payment of the subscription pays the next period, counted from the first payment. */
async function recordLaterPayments(run: MollieRun, later: MollieObject[], paid: FirstPaid) {
  const { tx, p, s, currency } = run;
  const { paidAt, interval } = paid;
  let paidCount = 0;
  for (const x of later) {
    if (!p.subscriptionId || x.subscriptionId !== p.subscriptionId)
      throw new MollieError(502, "subscription payment binding mismatch");
    if (x.status !== "paid") continue;
    paidCount++;
    const amount = centsOf(x.amount);
    if (String(x.amount?.currency).toLowerCase() !== currency || amount !== amountFor(p, s, paidCount))
      throw new MollieError(502, "subscription payment price mismatch");
    await recordPayment(tx, p, currency, {
      id: String(x.id),
      amountCents: amount,
      paidAt: paymentTime(x),
      refunded: refundedOf(x),
      reversedCents: reversedCentsOf(x),
      start: addInterval(paidAt, interval, paidCount),
      end: addInterval(paidAt, interval, paidCount + 1),
    });
  }
  return paidCount;
}

/**
 * Reads the subscription back and checks it is the purchase's; cancels it for a reversed first payment,
 * a buyer's cancellation or erasure,
 * stores its payments, and sets its amount for the next payment (a voucher's, then the price again).
 */
async function syncMollieSubscription(
  run: MollieRun,
  state: MollieState,
  call: MollieCall,
  paid: FirstPaid,
  subscriptionId: string,
) {
  const { p, s, currency, erasing, opts } = run;
  const { cfg, token, testmode } = call;
  const read = () => getSubscription(cfg, token, p.customerId!, subscriptionId, testmode);
  let sub = await read();
  if (sub.metadata?.academy_offer_purchase !== p.id || (sub.customerId && sub.customerId !== p.customerId))
    throw new MollieError(502, "subscription purchase binding mismatch");
  if (RUNNING.includes(String(sub.status)) && (erasing || opts.cancel || refundedOf(paid.first))) {
    await cancelSubscription(cfg, token, p.customerId!, subscriptionId, testmode);
    sub = await read();
  }
  state.subscriptionStatus = String(sub.status);
  state.running = RUNNING.includes(state.subscriptionStatus);
  const later = await subscriptionPayments(cfg, token, p.customerId!, subscriptionId, testmode);
  const paidCount = await recordLaterPayments(run, later, paid);
  // A voucher's payments at its amount, then the price again (Mollie has no coupons).
  const next = paidCount + 1;
  if (state.running && !erasing && centsOf(sub.amount) !== amountFor(p, s, next)) {
    await updateSubscriptionAmount(
      cfg,
      token,
      { customerId: p.customerId!, subscriptionId },
      { cents: amountFor(p, s, next), currency },
      testmode,
    );
  }
}

/** Finds or creates the first payment's subscription, then reads it back and ends it if the payment was reversed. */
export async function mollieSubscriptionSteps(run: MollieRun, state: MollieState, call: MollieCall, paid: FirstPaid) {
  const { p, erasing } = run;
  // Made also when the buyer cancels now (and ended at once below), so a later read doesn't make it after all.
  if (!p.subscriptionId && !erasing) await ensureMollieSubscription(run, call, paid);
  if (p.subscriptionId) await syncMollieSubscription(run, state, call, paid, p.subscriptionId);
}
