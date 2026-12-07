/**
 * Selling through Mangopay in the marketplace (ADR 0205). The buyer pays by card on
 * Mangopay's hosted page into a wallet of their own, for both sale models; the payout run moves
 * the money on later (payments/marketplace-mangopay.ts). Mangopay's webhooks are GET calls with an
 * event type and an id, not signed: Academy reads the object back and books what it says, each
 * step guarded, so a repeated or forged call changes nothing. A sweep reads pay-ins and bank wires
 * back that no webhook settled. Tax and invoices come from Academy, so Mangopay takes marketplace
 * payments only where the host lets Academy invoice.
 *
 * The parts live in mangopay/: the shared context, the checkout, the booking, the routes Mangopay
 * calls with the sweep, and the account page in Admin → Sales. This file puts them together, in order.
 */
import type { FastifyInstance } from "fastify";
import { openMangopay, type MangopayDeps } from "./mangopay/common.js";
import { mangopayCheckout } from "./mangopay/checkout.js";
import { payinBooking, webhookHandler } from "./mangopay/booking.js";
import { registerMangopayWebhook, scheduleMangopaySweep } from "./mangopay/webhook-routes.js";
import { registerMangopayAccountRoutes } from "./mangopay/account-routes.js";

export type { MangopayCheckoutInput, MangopayDeps, MangopayPick } from "./mangopay/common.js";

/** Mangopay in the commerce module: registers its routes and sweep, returns what the checkouts and payouts call. */
export function mangopayCommerce(app: FastifyInstance, deps: MangopayDeps) {
  const ctx = openMangopay(app, deps);
  const { candidate, checkout } = mangopayCheckout(app, ctx);
  const booking = payinBooking(app, ctx);
  const handle = webhookHandler(ctx, booking);
  // ── Platform: Mangopay's webhooks, then the sweep ──
  registerMangopayWebhook(app, ctx, handle);
  const sweep = scheduleMangopaySweep(app, ctx, booking.applyPayin);
  // ── Admin → Sales: the organisation's account at Mangopay ──
  registerMangopayAccountRoutes(app, ctx);

  return { candidate, checkout, sweep, handle };
}
