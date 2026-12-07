/**
 * Booking what Mangopay says: a pay-in's state on its order (paid or failed, refunds, chargebacks),
 * and what a webhook names, read back from Mangopay first. Each step is guarded, so a repeat changes nothing.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../../db/client.js";
import { audit } from "../../../compliance/audit.js";
import { lockLive } from "../../live/logistics-common.js";
import { reconcileWaitlist } from "../../live/waitlist.js";
import * as live from "../../live/repo.js";
import { recordRefund, recordSale } from "../../../payments/marketplace-balances.js";
import { invoiceSale, type Buyer } from "../../../payments/marketplace-invoices.js";
import { applyDispute, applyWire, refreshStatus, tenantOfUser } from "../../../payments/marketplace-mangopay.js";
import { disputeOf, disputesOf, getDispute, getPayin, getRefund, refundedOf } from "../../../payments/mangopay.js";
import type { Confirm } from "../confirmation.js";
import { ORDER_COLUMNS, type MangopayContext, type Order } from "./common.js";

/** The buyer as Mangopay's card page knew them: the email from the order, the card's country. */
const buyerOf = (payin: Record<string, any>, email: string | null): Buyer => {
  // A Klarna pay-in carries the billing name and address the buyer gave.
  const b = payin.Billing,
    a = b?.Address;
  return {
    name: b?.FirstName ? `${b.FirstName} ${b.LastName ?? ""}`.trim() : null,
    email,
    address: a?.AddressLine1
      ? [a.AddressLine1, a.AddressLine2, `${a.PostalCode ?? ""} ${a.City ?? ""}`.trim()].filter(Boolean).join("\n")
      : null,
    country: a?.Country ?? payin.CardInfo?.IssuingCountryCode ?? null,
    vatId: null,
  };
};

/** Booking a pay-in on its order, and finding the order of a pay-in. */
export function payinBooking(app: FastifyInstance, ctx: MangopayContext) {
  const { sql, config, deps } = ctx;

  /** Books what a pay-in's state says about its order: paid or failed, its refunds, its chargebacks. */
  async function applyPayin(o: Order, payin: Record<string, any>): Promise<string> {
    const mangopay = config.mangopay!;
    const outcomes: string[] = [];
    if (payin.Status === "SUCCEEDED") {
      let confirm: Confirm | null = null;
      await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
        if (o.liveSessionId) await lockLive(tx, o.tenantId);
        const paidAt = typeof payin.ExecutionDate === "number" ? new Date(payin.ExecutionDate * 1000) : null;
        const rows =
          await tx`update orders set status = 'paid', paid_at = coalesce(${paidAt}, now()) where id = ${o.id} and status in ('pending', 'expired', 'failed')`;
        if (rows.count > 0) confirm = await deps.fulfil(tx, o);
      });
      await invoiceSale(sql, o.id, buyerOf(payin, o.email)).catch((err: unknown) =>
        app.log.error({ err, order: o.id }, "marketplace invoice not issued"),
      );
      await recordSale(sql, o.id).catch((err: unknown) =>
        app.log.error({ err, order: o.id }, "marketplace sale not recorded"),
      );
      if (confirm) void deps.confirmPaid(confirm);
      outcomes.push("paid");
    } else if (payin.Status === "FAILED") {
      // The card page ran out (15 minutes) or the payment was refused.
      const status = payin.ResultCode === "101109" ? "expired" : "failed";
      await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
        if (o.liveSessionId) await lockLive(tx, o.tenantId);
        await tx`update orders set status = ${status} where id = ${o.id} and status = 'pending'`;
        const s = o.liveSessionId ? await live.getSession(tx, o.liveSessionId) : undefined;
        if (s) await reconcileWaitlist(tx, s);
      });
      return status;
    } else return String(payin.Status ?? "created").toLowerCase();
    // Refunds (made in Mangopay's dashboard), also partial ones, by their total.
    const refunded = await refundedOf(mangopay, o.payinId);
    if (refunded > 0) {
      await recordRefund(sql, o.id, refunded).catch((err: unknown) =>
        app.log.error({ err, order: o.id }, "marketplace refund not recorded"),
      );
      // Only a full refund takes the course away again.
      if (refunded >= o.amountCents) {
        await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
          if (o.liveSessionId) await lockLive(tx, o.tenantId);
          const rows =
            await tx`update orders set status = 'refunded', refunded_at = now() where id = ${o.id} and status = 'paid'`;
          if (rows.count === 0) return;
          await deps.revoke(tx, o);
          await audit(tx, { tenantId: o.tenantId, actorId: null, action: "order.refunded", target: `order:${o.id}` });
        });
        outcomes.push("refunded");
      } else outcomes.push("partial refund");
    }
    for (const d of await disputesOf(mangopay, o.payinId)) outcomes.push(await applyDispute(sql, mangopay, o.id, d));
    return outcomes.join(", ");
  }

  const orderOfPayin = async (payinId: string) => {
    const [o] = await sql<
      Order[]
    >`select ${ORDER_COLUMNS(sql)} from orders where mangopay_payin_id = ${payinId} and payment_provider = 'mangopay'`;
    return o ?? null;
  };

  return { applyPayin, orderOfPayin };
}

/** The handler of Mangopay's webhooks, over the pay-in booking. */
export function webhookHandler(ctx: MangopayContext, booking: ReturnType<typeof payinBooking>) {
  const { sql, config } = ctx;
  const { applyPayin, orderOfPayin } = booking;

  /** What one webhook names, read back from Mangopay and booked. */
  async function handle(event: string, id: string): Promise<string> {
    const mangopay = config.mangopay!;
    if (event.startsWith("PAYIN_NORMAL_")) {
      const o = await orderOfPayin(id);
      return o ? applyPayin(o, await getPayin(mangopay, id)) : "unknown order";
    }
    if (event.startsWith("PAYIN_REFUND_")) {
      const refund = await getRefund(mangopay, id);
      const o = await orderOfPayin(String(refund.InitialTransactionId ?? ""));
      return o ? applyPayin(o, await getPayin(mangopay, o.payinId)) : "unknown order";
    }
    if (event.startsWith("DISPUTE_")) {
      const raw = await getDispute(mangopay, id);
      const o = await orderOfPayin(String(raw.InitialTransactionId ?? ""));
      return o ? applyDispute(sql, mangopay, o.id, disputeOf(raw)) : "unknown order";
    }
    if (event.startsWith("PAYOUT_NORMAL_")) return applyWire(sql, mangopay, id);
    if (event === "PAYOUT_REFUND_SUCCEEDED") {
      // The bank sent the wire back: Mangopay credits the wallet again with a refund of the payout.
      const refund = await getRefund(mangopay, id);
      return applyWire(sql, mangopay, String(refund.InitialTransactionId ?? ""), true);
    }
    // The organisations' accounts: users by their id, verifications and recipients by theirs.
    let tenantId: string | null = null;
    if (event.startsWith("USER_")) tenantId = await tenantOfUser(sql, id);
    else if (event.startsWith("IDENTITY_VERIFICATION_")) {
      [{ tenantId = null } = {}] = await sql<
        { tenantId: string }[]
      >`select tenant_id from organisation_payments where mangopay_status->>'verificationId' = ${id}`;
    } else if (event.startsWith("RECIPIENT_")) {
      [{ tenantId = null } = {}] = await sql<
        { tenantId: string }[]
      >`select tenant_id from organisation_payments where mangopay_recipient_id = ${id}`;
    } else return "ignored";
    if (!tenantId) return "unknown account";
    await refreshStatus(sql, mangopay, tenantId);
    return "account refreshed";
  }

  return handle;
}
