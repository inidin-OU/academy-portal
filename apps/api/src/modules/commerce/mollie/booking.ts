/**
 * Booking what Mollie says: a payment's current state on its order (paid or failed, refunds, chargebacks).
 * Each step is guarded, so a repeated webhook or read-back changes nothing.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../../db/client.js";
import { audit } from "../../../compliance/audit.js";
import { lockLive } from "../../live/logistics-common.js";
import { reconcileWaitlist } from "../../live/waitlist.js";
import * as live from "../../live/repo.js";
import { recordDispute, recordDisputeWon, recordRefund, recordSale } from "../../../payments/marketplace-balances.js";
import { invoiceSale, type Buyer } from "../../../payments/marketplace-invoices.js";
import { buyerOfPayment, centsOf, chargebacksOf } from "../../../payments/mollie.js";
import type { Confirm } from "../confirmation.js";
import type { MollieContext, PaidOrder } from "./common.js";

/** The buyer as Mollie's checkout knew them; a Klarna payment carries the billing address the buyer gave. */
const buyerOf = (payment: Record<string, any>, email: string | null): Buyer => buyerOfPayment(payment, email);

/** Booking a payment's state on its order. */
export function paymentBooking(app: FastifyInstance, ctx: MollieContext) {
  const { deps, sql, config } = ctx;

  /** Books what a payment's current state says about its order. */
  async function applyPayment(
    o: PaidOrder & { email: string | null; status: string; agency: boolean; amountCents: number },
    payment: Record<string, any>,
    token: string,
  ): Promise<string> {
    const outcomes: string[] = [];
    if (payment.status === "paid" || payment.paidAt) {
      let confirm: Confirm | null = null;
      await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
        if (o.liveSessionId) await lockLive(tx, o.tenantId);
        const rows =
          await tx`update orders set status = 'paid', paid_at = coalesce(${payment.paidAt ? new Date(payment.paidAt) : null}, now())
          where id = ${o.id} and status in ('pending', 'expired', 'failed')`;
        if (rows.count > 0) confirm = await deps.fulfil(tx, o);
      });
      await invoiceSale(sql, o.id, buyerOf(payment, o.email)).catch((err: unknown) =>
        app.log.error({ err, order: o.id }, "marketplace invoice not issued"),
      );
      await recordSale(sql, o.id).catch((err: unknown) =>
        app.log.error({ err, order: o.id }, "marketplace sale not recorded"),
      );
      if (confirm) void deps.confirmPaid(confirm);
      outcomes.push("paid");
    } else if (["expired", "failed", "canceled"].includes(String(payment.status))) {
      const status = payment.status === "failed" ? "failed" : "expired";
      await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
        if (o.liveSessionId) await lockLive(tx, o.tenantId);
        await tx`update orders set status = ${status} where id = ${o.id} and status = 'pending'`;
        const s = o.liveSessionId ? await live.getSession(tx, o.liveSessionId) : undefined;
        if (s) await reconcileWaitlist(tx, s);
      });
      return status;
    }
    // Refunds, also partial ones: Mollie reports the running total.
    const refunded = centsOf(payment.amountRefunded);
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
    // Chargebacks: each once, and a reversed one credited back.
    if (centsOf(payment.amountChargedBack) > 0 || payment._links?.chargebacks) {
      const list = await chargebacksOf(config.mollie!, token, String(payment.id), o.agency && config.mollie!.testmode);
      for (const c of list) {
        const booked = await recordDispute(sql, o.id, { id: c.id, amountCents: c.amountCents, feeCents: 0 }, o.agency);
        if (c.reversed) await recordDisputeWon(sql, c.id, o.agency);
        outcomes.push(`chargeback: ${c.reversed ? "reversed" : booked}`);
      }
    }
    return outcomes.join(", ") || String(payment.status ?? "ignored");
  }

  return applyPayment;
}
