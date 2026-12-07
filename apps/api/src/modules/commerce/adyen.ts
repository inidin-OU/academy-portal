/**
 * Selling through Adyen for Platforms in the marketplace (ADR 0205). The buyer pays on a
 * payment link (Adyen's hosted page). With agency the payment is split at once: the organisation's
 * share (the price less the commission) into its balance account, the commission to the platform's;
 * with resale it all goes to the platform's balance account. Adyen signs its webhooks (HMAC), and
 * Academy checks every signature before it books anything. Tax and invoices come from Academy, so
 * Adyen takes marketplace payments only where the host lets Academy invoice.
 *
 * The parts live in adyen/: the shared context, the checkout, the webhooks Adyen calls, and the two
 * account pages in Admin → Sales. This file puts them together, registering the routes in their order.
 */
import type { FastifyInstance } from "fastify";
import type { AdyenDeps } from "./adyen/common.js";
import { openAdyen } from "./adyen/context.js";
import { adyenCheckout, ownAdyenCheckout } from "./adyen/checkout.js";
import { registerAdyenPlatformWebhook, registerAdyenWebhook, registerOwnAdyenWebhook } from "./adyen/webhook-routes.js";
import { registerAdyenAccountRoutes } from "./adyen/account-routes.js";
import { registerOwnAdyenAccountRoutes } from "./adyen/own-account-routes.js";

export { OWN_WEBHOOK_EVENTS } from "./adyen/common.js";
export type { AdyenDeps, AdyenPick, OwnAdyenPick } from "./adyen/common.js";

/** Adyen for the commerce routes: registers its webhooks and account routes, and returns its checkout. */
export function adyenCommerce(app: FastifyInstance, deps: AdyenDeps) {
  const ctx = openAdyen(app, deps);
  const { candidate, commissionFor, checkout } = adyenCheckout(app, ctx);
  const { ownReady, ownPick, ownCheckout } = ownAdyenCheckout(app, ctx);
  // ── Platform: Adyen's standard webhook (payments, refunds, chargebacks) ──
  registerAdyenWebhook(app, ctx);
  // ── Platform: Adyen's balance platform webhook (account holders, transfers), signed over the raw body ──
  registerAdyenPlatformWebhook(app, ctx);
  // ── Admin → Sales: the organisation's account holder at Adyen ──
  registerAdyenAccountRoutes(app, ctx);
  // ── The organisation's own Adyen account (ADR 0273, 0259): its webhook, then Admin → Sales → Payments ──
  registerOwnAdyenWebhook(app, ctx);
  registerOwnAdyenAccountRoutes(app, ctx);

  return { candidate, commissionFor, checkout, ownReady, ownPick, ownCheckout };
}
