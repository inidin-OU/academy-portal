import type postgres from "postgres";
import { withTenant, type Sql } from "../../db/client.js";
import { audit } from "../../compliance/audit.js";
import { checkoutAmounts, type StripeEvent } from "../../payments/stripe.js";
import { recordSale } from "../../payments/marketplace-balances.js";
import { buyerOf, invoiceSale } from "../../payments/marketplace-invoices.js";
import { applyPremiumEvent } from "../../premium/subscriptions.js";
import { applyCompanionEvent } from "../../companion/orders.js";
import { applyOrgEvent } from "../../billing/subscriptions.js";
import { applyAddonEvent } from "../../billing/addon-orders.js";
import * as live from "../live/repo.js";
import { lockLive } from "../live/logistics-common.js";
import { reconcileWaitlist } from "../live/waitlist.js";
import type { Confirm } from "./confirmation.js";
import type { Commerce } from "./context.js";
import { fulfil, revoke } from "./fulfilment.js";
import { orderItem } from "./items.js";
import { applyOfferEvent } from "./offers.js";
import { markInvoicePaid, markOrderPaid, orderOfInvoice, orderOfSession } from "./repo.js";
import { chargeRefunded, disputeClosed, disputeCreated } from "./stripe-refunds.js";

/** Whose Stripe account an event comes from: an organisation's own, the platform's, or a connected account's. */
export type EventScope = { tenantId: string } | "server" | { connected: string };

/** A Stripe event about an order, with what every step reads of it. */
export interface OrderEvent {
  c: Commerce;
  event: StripeEvent;
  scope: EventScope;
  obj: Record<string, unknown>;
  /** The connected account (ADR 0205) whose event it is. */
  connected: string | null;
  /** The orders the event may touch: those of the account whose secret signed it. */
  inScope: postgres.PendingQuery<postgres.Row[]>;
  /** A sale through the platform's marketplace. */
  marketplace: boolean;
  paymentIntent: string | null;
  /** Applies another event in the same scope. */
  reapply: (event: StripeEvent) => Promise<string>;
}

/**
 * The platform's own sales in its account: Premium (ADR 0089), courses on request and packs of
 * points (ADR 0148), organisation plans (ADR 0098), add-ons (ADR 0413, 0419) and course offers.
 */
async function applyPlatformEvent(c: Commerce, event: StripeEvent, scope: { tenantId: string } | "server") {
  const premiumOutcome = await applyPremiumEvent({ sql: c.sql, config: c.config, mailer: c.mailer }, event, scope);
  if (premiumOutcome) return premiumOutcome;
  const companionOutcome = await applyCompanionEvent(c.sql, event, scope);
  if (companionOutcome) return companionOutcome;
  const orgOutcome = await applyOrgEvent({ sql: c.sql, config: c.config }, event, scope);
  // Add-ons booked on a plan's Checkout (ADR 0419) are read too.
  const addonOutcome = await applyAddonEvent(
    { sql: c.sql, config: c.config, mailer: c.mailer, log: c.log },
    event,
    scope,
  );
  if (orgOutcome) return orgOutcome;
  if (addonOutcome) return addonOutcome;
  const offerOutcome = await applyOfferEvent(
    { sql: c.sql, keyring: c.keyring, kms: c.kms, config: c.config, mailer: c.mailer },
    event,
    scope,
  );
  if (offerOutcome) return offerOutcome;
  return null;
}

/**
 * An event only touches orders of the account whose secret signed it: an organisation's own
 * webhook reaches its orders taken with its account; the platform's those taken with the
 * platform's account (the marketplace, ADR 0200).
 */
const scopeOf = (sql: Sql, scope: EventScope, connected: string | null) =>
  scope === "server"
    ? sql`and stripe_account = 'platform'`
    : connected
      ? sql`and stripe_account = 'connected' and stripe_connected_account = ${connected}`
      : sql`and tenant_id = ${(scope as { tenantId: string }).tenantId} and stripe_account = 'organisation'`;

/** A Checkout payment came through: the order is paid and gives what it was for. */
async function markPaid(e: OrderEvent) {
  const { c, obj } = e;
  const o = await orderOfSession(c.sql, String(obj.id), e.inScope);
  if (!o) return "unknown order";
  // What Stripe charged (before discount, discount, tax) and the invoice, for the buyer's and the organisation's records.
  const amounts = checkoutAmounts(obj);
  let paidSession: Confirm | null = null;
  await withTenant(c.sql, { tenantId: o.tenantId }, async (tx) => {
    if (o.liveSessionId) await lockLive(tx, o.tenantId);
    const rows = await markOrderPaid(tx, o.id, e.paymentIntent, amounts);
    if (rows.count === 0) return;
    paidSession = await fulfil(tx, o);
  });
  // A marketplace sale: the commission and the organisation's share (ADR 0205).
  if (e.marketplace) {
    // Academy's tax and invoice first (where the host lets Academy invoice), then the share on the net (ADR 0205).
    await invoiceSale(c.sql, o.id, buyerOf(obj)).catch((err: unknown) =>
      c.log.error({ err, order: o.id }, "marketplace invoice not issued"),
    );
    await recordSale(c.sql, o.id).catch((err: unknown) =>
      c.log.error({ err, order: o.id }, "marketplace sale not recorded"),
    );
  }
  if (paidSession) void c.confirmPaid(paidSession);
  return "paid";
}

/** A Checkout Session that ended without payment. */
async function settle(e: OrderEvent, status: "expired" | "failed") {
  const o = await orderOfSession(e.c.sql, String(e.obj.id), e.inScope);
  if (!o) return "unknown order";
  await withTenant(e.c.sql, { tenantId: o.tenantId }, async (tx) => {
    if (o.liveSessionId) await lockLive(tx, o.tenantId);
    await tx`update orders set status = ${status} where id = ${o.id} and status = 'pending'`;
    const s = o.liveSessionId ? await live.getSession(tx, o.liveSessionId) : undefined;
    if (s) await reconcileWaitlist(tx, s);
  });
  return status;
}

/** Card payments are paid now; bank debits and vouchers confirm later (async_payment_succeeded). */
async function sessionCompleted(e: OrderEvent) {
  if (e.obj.payment_status === "paid" || e.obj.payment_status === "no_payment_required") return markPaid(e);
  const o = await orderOfSession(e.c.sql, String(e.obj.id), e.inScope);
  const paymentIntent = e.paymentIntent;
  if (o && paymentIntent)
    await withTenant(
      e.c.sql,
      { tenantId: o.tenantId },
      (tx) => tx`update orders set payment_intent_id = ${paymentIntent} where id = ${o.id}`,
    );
  return "awaiting payment";
}

/** Orders booked on invoice only; invoices of Checkout payments are settled with the Checkout Session. */
async function invoicePaid(e: OrderEvent) {
  const { c, obj } = e;
  const [o] = await orderOfInvoice(c.sql, String(obj.id), e.inScope);
  if (!o) return "ignored";
  let confirm: Confirm | null = null;
  await withTenant(c.sql, { tenantId: o.tenantId }, async (tx) => {
    if (o.liveSessionId) await lockLive(tx, o.tenantId);
    const rows = await markInvoicePaid(
      tx,
      o.id,
      typeof obj.amount_paid === "number" ? obj.amount_paid : null,
      typeof obj.tax === "number" ? obj.tax : null,
    );
    if (rows.count === 0) return;
    if (o.accessGrantedAt) {
      await audit(tx, {
        tenantId: o.tenantId,
        actorId: o.userId,
        action: "order.paid",
        target: `order:${o.id}`,
        details: orderItem(o),
      });
      return;
    }
    await tx`update orders set access_granted_at = now() where id = ${o.id}`;
    confirm = await fulfil(tx, o);
  });
  if (confirm) void c.confirmPaid(confirm);
  return "paid";
}

/** An invoice voided or uncollectible: the order failed, and access given on booking ends with it. */
async function invoiceCancelled(e: OrderEvent) {
  const [o] = await orderOfInvoice(e.c.sql, String(e.obj.id), e.inScope);
  if (!o) return "ignored";
  await withTenant(e.c.sql, { tenantId: o.tenantId }, async (tx) => {
    if (o.liveSessionId) await lockLive(tx, o.tenantId);
    const rows = await tx`update orders set status = 'failed' where id = ${o.id} and status = 'pending'`;
    if (rows.count === 0) return;
    if (o.accessGrantedAt) await revoke(tx, o);
    await audit(tx, {
      tenantId: o.tenantId,
      actorId: null,
      action: "order.invoice_cancelled",
      target: `order:${o.id}`,
      details: orderItem(o),
    });
  });
  return "cancelled";
}

/** Applies an order's event. */
function onOrderEvent(e: OrderEvent): Promise<string> | string {
  switch (e.event.type) {
    case "checkout.session.completed":
      return sessionCompleted(e);
    case "checkout.session.async_payment_succeeded":
      return markPaid(e);
    case "checkout.session.async_payment_failed":
      return settle(e, "failed");
    case "checkout.session.expired":
      return settle(e, "expired");
    case "invoice.paid":
      return invoicePaid(e);
    case "invoice.voided":
    case "invoice.marked_uncollectible":
      return invoiceCancelled(e);
    case "charge.refunded":
      return chargeRefunded(e);
    case "charge.dispute.created":
      return disputeCreated(e);
    case "charge.dispute.closed":
      return disputeClosed(e);
    default:
      return "ignored";
  }
}

/** Applies a payment event to its order. Every transition is guarded by the current status, so redelivery is harmless. */
export async function applyStripeEvent(c: Commerce, event: StripeEvent, scope: EventScope): Promise<string> {
  // A connected account's events (ADR 0205) only ever concern marketplace orders.
  const connected = typeof scope === "object" && "connected" in scope ? scope.connected : null;
  if (typeof scope === "string" || "tenantId" in scope) {
    const outcome = await applyPlatformEvent(c, event, scope);
    if (outcome) return outcome;
  }
  const obj = event.data.object;
  return onOrderEvent({
    c,
    event,
    scope,
    obj,
    connected,
    inScope: scopeOf(c.sql, scope, connected),
    marketplace: scope === "server" || !!connected,
    paymentIntent: typeof obj.payment_intent === "string" ? obj.payment_intent : null,
    reapply: (next) => applyStripeEvent(c, next, scope),
  });
}
