import { withTenant } from "../../db/client.js";
import { audit } from "../../compliance/audit.js";
import { checkoutSessionOfPayment, type StripeConfig } from "../../payments/stripe.js";
import { marketplaceSettings } from "../../payments/marketplace.js";
import {
  recordDispute,
  recordDisputeWon,
  recordRefund,
  refundKeepsCommission,
} from "../../payments/marketplace-balances.js";
import { returnApplicationFee, reverseChargeTransfer } from "../../payments/stripe-connect.js";
import { lockLive } from "../live/logistics-common.js";
import { revoke } from "./fulfilment.js";
import { orderItem } from "./items.js";
import { disputedOrder, orderOfPayment } from "./repo.js";
import type { OrderEvent } from "./stripe-events.js";

// Refunds and disputes of Stripe payments; a marketplace sale's take back the organisation's share (ADR 0205).

/** The platform's fee on a charge (agency), by its id. */
const applicationFeeOf = (obj: Record<string, unknown>) =>
  typeof obj.application_fee === "string"
    ? obj.application_fee
    : typeof (obj.application_fee as { id?: unknown } | null)?.id === "string"
      ? String((obj.application_fee as { id: string }).id)
      : null;

/** The fee goes back with the refund unless the commission is kept; what Stripe returned, 0 when it failed. */
async function returnFee(e: OrderEvent, orderId: string, feeId: string, stripe: StripeConfig, refundedCents: number) {
  const keep = await refundKeepsCommission(e.c.sql, orderId);
  return returnApplicationFee(stripe, feeId, {
    chargeCents: typeof e.obj.amount === "number" ? e.obj.amount : 0,
    refundedCents,
    keep,
  }).catch((err: unknown) => {
    e.c.log.error(
      { err, order: orderId, fee: feeId },
      "platform fee not returned with the refund: return it in Stripe and correct the booking",
    );
    return 0;
  });
}

/** A marketplace order's refund, also a partial one, takes back the organisation's share (ADR 0205). */
async function refundShare(e: OrderEvent, paymentIntent: string, refundedCents: number) {
  const [mp] = await e.c.sql<
    { id: string }[]
  >`select id from orders where payment_intent_id = ${paymentIntent} ${e.inScope}`;
  if (!mp) return;
  // A charge with the platform's fee (agency): Academy books what Stripe returned.
  const feeId = applicationFeeOf(e.obj);
  let feeReturned: number | undefined;
  if (feeId && e.c.config.stripe) feeReturned = await returnFee(e, mp.id, feeId, e.c.config.stripe, refundedCents);
  await recordRefund(e.c.sql, mp.id, refundedCents, feeReturned).catch((err: unknown) =>
    e.c.log.error({ err, order: mp.id }, "marketplace refund not recorded"),
  );
}

/** A refund; only a full refund takes the course away again. */
export async function chargeRefunded(e: OrderEvent) {
  const { obj, paymentIntent } = e;
  if (e.marketplace && paymentIntent && typeof obj.amount_refunded === "number")
    await refundShare(e, paymentIntent, obj.amount_refunded);
  if (obj.refunded !== true || !paymentIntent) return "partial refund";
  const [o] = await orderOfPayment(e.c.sql, paymentIntent, e.inScope);
  if (!o) return "unknown order";
  await withTenant(e.c.sql, { tenantId: o.tenantId }, async (tx) => {
    if (o.liveSessionId) await lockLive(tx, o.tenantId);
    const rows =
      await tx`update orders set status = 'refunded', refunded_at = now() where id = ${o.id} and status = 'paid'`;
    if (rows.count === 0) return;
    await revoke(tx, o);
    await audit(tx, {
      tenantId: o.tenantId,
      actorId: null,
      action: "order.refunded",
      target: `order:${o.id}`,
      details: orderItem(o),
    });
  });
  return "refunded";
}

/**
 * Stripe keeps no order between events: a dispute can come before its payment's own event. Then
 * the payment first, from its Checkout Session (its steps are guarded, so the event itself
 * changes nothing later). Whether there was a session to apply.
 */
async function paymentFirst(e: OrderEvent, paymentIntent: string, stripe: StripeConfig) {
  const session = await checkoutSessionOfPayment(stripe, paymentIntent, e.connected).catch((err: unknown) => {
    e.c.log.warn({ err, paymentIntent }, "checkout session of a dispute not found");
    return null;
  });
  if (!session) return false;
  await e.reapply({ id: `${e.event.id}:session`, type: "checkout.session.completed", data: { object: session } });
  return true;
}

/** Where the organisation bears disputes, its share is taken back from a destination charge's transfer. */
const reverseShare = (
  e: OrderEvent,
  mp: { id: string; shareCents: number | null },
  feeCents: number,
  stripe: StripeConfig,
  charge: string,
) =>
  reverseChargeTransfer(stripe, charge, Math.max(0, mp.shareCents ?? 0) + feeCents, `dispute-${String(e.obj.id)}`).then(
    () => true,
    (err: unknown) => {
      e.c.log.warn({ err, order: mp.id }, "dispute transfer reversal failed; booked against the balance");
      return false;
    },
  );

/** A dispute on a marketplace sale (ADR 0205); an organisation's own account keeps its disputes to itself. */
export async function disputeCreated(e: OrderEvent) {
  const { c, obj, paymentIntent } = e;
  if (!e.marketplace || !paymentIntent) return "ignored";
  let [mp] = await disputedOrder(c.sql, paymentIntent, e.inScope);
  if (!mp && c.config.stripe && (await paymentFirst(e, paymentIntent, c.config.stripe)))
    [mp] = await disputedOrder(c.sql, paymentIntent, e.inScope);
  if (!mp) return "unknown order";
  const amountCents = typeof obj.amount === "number" ? obj.amount : 0;
  const txs = Array.isArray(obj.balance_transactions) ? (obj.balance_transactions as { fee?: number }[]) : [];
  const feeCents = txs.reduce((s, t) => s + (typeof t.fee === "number" ? t.fee : 0), 0);
  // A direct charge's dispute is the connected account's own at Stripe.
  let atStripe = mp.stripeAccount === "connected";
  if (
    !atStripe &&
    mp.destination &&
    c.config.stripe &&
    (await marketplaceSettings(c.sql)).payouts.disputeCostsBy === "organisation" &&
    typeof obj.charge === "string"
  )
    atStripe = await reverseShare(e, mp, feeCents, c.config.stripe, obj.charge);
  return `dispute: ${await recordDispute(c.sql, mp.id, { id: String(obj.id), amountCents, feeCents }, atStripe)}`;
}

/** A dispute closed: a won one is booked back for the organisation. */
export async function disputeClosed(e: OrderEvent) {
  const { obj } = e;
  if (!e.marketplace || obj.status !== "won") return obj.status === "lost" ? "dispute lost" : "ignored";
  return (await recordDisputeWon(e.c.sql, String(obj.id), !!e.connected)) ? "dispute won" : "ignored";
}
