/**
 * Selling through Mollie in the marketplace (ADR 0205). With resale the platform takes the
 * payment on its own Mollie account (its API key); with agency on the organisation's account,
 * connected through Mollie's OAuth, with the commission as application fee. Mollie's webhook names
 * only the payment: Academy reads it back with the credential the order was taken with and books
 * what changed (paid, refunds, chargebacks), each step guarded, so a repeated call changes nothing.
 * Tax and invoices come from Academy here (Mollie has no Stripe Tax), so Mollie takes marketplace
 * payments only where the host lets Academy invoice.
 *
 * The parts live in mollie/: the shared context, the checkout, the booking, the routes Mollie calls
 * with the sweep, the own account and the account page in Admin → Sales. This file puts them together, in order.
 */
import type { FastifyInstance } from "fastify";
import { openMollie, type MollieDeps } from "./mollie/common.js";
import { mollieCheckout } from "./mollie/checkout.js";
import { paymentBooking } from "./mollie/booking.js";
import { registerMollieWebhook, scheduleMollieSweep } from "./mollie/webhook-routes.js";
import { ownMollie } from "./mollie/own.js";
import { registerMollieAccountRoutes } from "./mollie/account-routes.js";

export type { CheckoutInput, MollieDeps, MolliePick } from "./mollie/common.js";

/** Mollie in the commerce module: registers its routes and sweep, returns what the checkouts call. */
export function mollieCommerce(app: FastifyInstance, deps: MollieDeps) {
  const ctx = openMollie(app, deps);
  const { candidate, feeOf, checkout } = mollieCheckout(app, ctx);
  const applyPayment = paymentBooking(app, ctx);
  // ── Platform: Mollie's webhook, then the sweep ──
  registerMollieWebhook(app, ctx, applyPayment);
  const sweep = scheduleMollieSweep(app, ctx, applyPayment);
  // ── The organisation's own account (ADR 0268, 0259) ──
  const own = ownMollie(ctx);
  // ── Admin → Sales: the organisation's Mollie account ──
  registerMollieAccountRoutes(app, ctx, own);

  return { candidate, feeOf, checkout, ownReady: own.ownReady, ownPick: own.ownPick, sweep };
}
