import type { FastifyInstance } from "fastify";
import { InvoicePaymentOptionsRequest, PaymentRouteRequest, PaymentSettingsRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { routeOf } from "../../payments/marketplace.js";
import type { Commerce } from "./context.js";
import {
  connectOwnStripe,
  disconnectOwnStripe,
  ownAllowed,
  saveInvoicePayment,
  saveRoute,
  saveStripeOptions,
} from "./payment-settings.js";
import { assertSellingOpen } from "./selling.js";

/** Admin → Sales: connecting the organisation's own Stripe account, its options, and the way it sells. */
export function stripeAccountRoutes(app: FastifyInstance, c: Commerce) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };

  /** Connects the organisation's Stripe account. The key is checked with Stripe before it is saved. */
  app.put("/v1/admin/payments", admins, async (req) => {
    const body = parseBody(PaymentSettingsRequest, req.body);
    const user = req.user;
    await ownAllowed(c.sql, user.tid);
    if (body.secretKey) return connectOwnStripe(c, user, body);
    // Options only: keep the stored keys.
    await saveStripeOptions(c, user, body);
    return { ok: true };
  });

  /** Which way the organisation sells, while the platform allows both (ADR 0200). */
  app.put("/v1/admin/payments/route", admins, async (req) => {
    const { route } = parseBody(PaymentRouteRequest, req.body);
    const user = req.user;
    if (!(await routeOf(c.sql, user.tid)).allowed[route])
      throw new HttpError(
        409,
        "payment_route_not_allowed",
        "this platform doesn't allow that way of selling for the organisation",
      );
    if (route === "marketplace") await assertSellingOpen(c.sql, user.tid);
    await saveRoute(c.sql, user, route);
    await withTenant(c.sql, { tenantId: user.tid }, (tx) =>
      audit(tx, { tenantId: user.tid, actorId: user.sub, action: "payments.route_changed", details: { route } }),
    );
    return { ok: true };
  });

  /** Payment on invoice (ADR 0023): only with the organisation's own Stripe account. */
  app.put("/v1/admin/payments/invoice", admins, async (req) => {
    const body = parseBody(InvoicePaymentOptionsRequest, req.body);
    await withTenant(c.sql, { tenantId: req.user.tid }, (tx) => saveInvoicePayment(tx, req.user, body));
    return { ok: true };
  });

  app.delete("/v1/admin/payments", admins, async (req) => {
    await withTenant(c.sql, { tenantId: req.user.tid }, (tx) => disconnectOwnStripe(tx, req.user));
    return { ok: true };
  });
}
