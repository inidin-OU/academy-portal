import type { FastifyInstance } from "fastify";
import { canSee } from "../live/access.js";
import { bookingRoutes } from "./booking-routes.js";
import { catalogueRoutes } from "./catalogue-routes.js";
import { openCommerce, type CommerceDeps } from "./context.js";
import { courseCheckoutRoutes } from "./course-checkout-routes.js";
import { joinRoutes } from "./join-routes.js";
import { marketplaceAdminRoutes } from "./marketplace-admin-routes.js";
import { marketplaceInvoiceRoutes } from "./marketplace-invoice-routes.js";
import { salesAdminRoutes } from "./sales-admin-routes.js";
import { stripeAccountRoutes } from "./stripe-account-routes.js";
import { stripeWebhookRoutes } from "./stripe-webhook-routes.js";

export type { ReadBackPayments } from "./context.js";

declare module "fastify" {
  interface FastifyInstance {
    /** Reads back the Mollie and Mangopay payments still open now, as their five-minute sweeps do (tests). */
    readBackPayments: () => Promise<void>;
  }
}

/**
 * Selling: the organisations' public pages, checkout and invoices for courses, live sessions and
 * mentoring, joining an organisation, Admin → Sales with the marketplace, and the payment
 * providers' webhooks. The providers other than Stripe register their own routes first.
 */
export async function commerceRoutes(app: FastifyInstance, deps: CommerceDeps) {
  const c = openCommerce(app, deps, canSee);
  catalogueRoutes(app, c);
  bookingRoutes(app, c);
  joinRoutes(app, c);
  courseCheckoutRoutes(app, c);
  salesAdminRoutes(app, c);
  marketplaceAdminRoutes(app, c);
  marketplaceInvoiceRoutes(app, c);
  stripeAccountRoutes(app, c);
  await stripeWebhookRoutes(app, c);
}
