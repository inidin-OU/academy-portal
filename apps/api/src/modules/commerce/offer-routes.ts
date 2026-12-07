/**
 * The routes of an organisation's course offers: its own management, the shop view, checkout, the buyer's purchases,
 * Mollie's webhook and the purchase actions. Each group lives in offer-routes/ and is registered here.
 */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { CellDirectory } from "../../cells/directory.js";
import type { OfferDeps } from "./offers.js";
import { offerRoutesContext } from "./offer-routes/shared.js";
import { registerOfferAdminRoutes } from "./offer-routes/admin-routes.js";
import { registerOfferShopRoute } from "./offer-routes/shop-route.js";
import { registerOfferCheckoutRoute } from "./offer-routes/checkout-route.js";
import { registerOwnPurchaseRoutes } from "./offer-routes/purchase-routes.js";
import { registerOfferMollieWebhook } from "./offer-routes/mollie-webhook.js";
import { registerPurchaseActionRoutes } from "./offer-routes/purchase-actions.js";

/** Registers the course offer routes, with one shared context; none of their answers is cached. */
export async function courseOfferRoutes(
  app: FastifyInstance,
  deps: OfferDeps & { directory: CellDirectory; redis: Redis },
) {
  const ctx = offerRoutesContext(app, deps);
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });
  registerOfferAdminRoutes(ctx);
  registerOfferShopRoute(ctx);
  registerOfferCheckoutRoute(ctx);
  registerOwnPurchaseRoutes(ctx);
  registerOfferMollieWebhook(ctx);
  registerPurchaseActionRoutes(ctx);
}
