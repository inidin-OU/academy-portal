import type { FastifyInstance } from "fastify";
import type { VivaDeps } from "./viva/common.js";
import { openViva } from "./viva/context.js";
import { ownVivaCheckout, vivaCheckout } from "./viva/checkout.js";
import {
  registerOwnVivaReturns,
  registerOwnVivaWebhooks,
  registerVivaReturns,
  registerVivaWebhooks,
  scheduleVivaSweep,
} from "./viva/webhook-routes.js";
import { registerVivaAccountRoutes } from "./viva/account-routes.js";
import { registerOwnVivaAccountRoutes } from "./viva/own-account-routes.js";

/**
 * Selling through Viva.com in the marketplace (ADR 0205). With resale the buyer pays the
 * platform's marketplace account on Viva's Smart Checkout; with agency the buyer pays the
 * organisation, a merchant of the platform's ISV account, and Viva withholds the commission as the
 * ISV fee. Viva doesn't sign its webhooks: each is only a reason to read the transaction back, and
 * only what Viva answers then is booked. Chargebacks show only in a transaction's state, which a
 * sweep reads every six hours (payments/marketplace-viva.ts). Tax and invoices come from Academy, so Viva takes marketplace
 * payments only where the host lets Academy invoice.
 *
 * The parts live in viva/: the shared context, the checkout, the routes Viva calls, and the two
 * account pages in Admin → Sales. This file puts them together, registering the routes in their order.
 */

export { OWN_WEBHOOK_EVENTS } from "./viva/common.js";
export type { OwnVivaPick, VivaDeps, VivaPick } from "./viva/common.js";

export function vivaCommerce(app: FastifyInstance, deps: VivaDeps) {
  const ctx = openViva(app, deps);
  const { candidate, commissionFor, checkout } = vivaCheckout(app, ctx);
  const { ownReady, ownPick, ownCheckout } = ownVivaCheckout(app, ctx);
  // ── Platform: Viva's webhooks and the buyer back from its checkout; the chargeback sweep ──
  registerVivaWebhooks(app, ctx);
  registerVivaReturns(app, ctx);
  scheduleVivaSweep(app, ctx);
  // ── Admin → Sales: the organisation's account at Viva ──
  registerVivaAccountRoutes(app, ctx);
  // ── The organisation's own Viva account (ADR 0271, 0259): its webhook and the buyer back, then Admin → Sales → Payments ──
  registerOwnVivaWebhooks(app, ctx);
  registerOwnVivaReturns(app, ctx);
  registerOwnVivaAccountRoutes(app, ctx);

  return { candidate, commissionFor, checkout, sweep: ctx.sweep, handle: ctx.handle, ownReady, ownPick, ownCheckout };
}
