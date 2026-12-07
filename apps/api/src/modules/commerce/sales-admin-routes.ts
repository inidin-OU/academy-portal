import type { FastifyInstance } from "fastify";
import {
  OwnProviderRequest,
  SaveOrganisationTaxRates,
  type OrganisationTaxRate,
  type PaymentSettingsView,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { ownChoices, saveOwnProvider } from "../../payments/own-providers.js";
import { organisationTaxRates, saveOrganisationTaxRates } from "../../payments/marketplace-invoices.js";
import { orderViews } from "./bookings.js";
import type { Commerce } from "./context.js";
import { paymentSettingsView } from "./payment-settings.js";
import { hasPayments } from "./selling.js";

/** Admin → Sales: the organisation's orders, how it takes payments, its own provider and tax rates. */
export function salesAdminRoutes(app: FastifyInstance, c: Commerce) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };

  app.get("/v1/admin/orders", admins, async (req) => {
    const orders = await orderViews(c.sql, req.user.tid);
    return { orders, payments: await hasPayments(c, req.user.tid) };
  });

  // ── Organisation's own Stripe account (Admin → Sales) ───────────────────

  app.get("/v1/admin/payments", admins, async (req): Promise<PaymentSettingsView> =>
    paymentSettingsView(c, req.user.tid),
  );

  /** The provider the organisation sells with on its own account (ADR 0259): only one it can sell with now. */
  app.put("/v1/admin/payments/own-provider", admins, async (req) => {
    const { provider } = parseBody(OwnProviderRequest, req.body);
    const user = req.user;
    if (!(await c.ownReady[provider]?.(user.tid)))
      throw new HttpError(409, "own_provider_unavailable", "connect this provider's account first");
    await saveOwnProvider(c.sql, user.tid, provider);
    await withTenant(c.sql, { tenantId: user.tid }, (tx) =>
      audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "payments.own_provider_changed",
        details: { provider },
      }),
    );
    return { ownProvider: { current: provider, choices: await ownChoices(c.ownReady, user.tid) } };
  });

  /** The organisation's own tax rates for Academy's invoices in its name (ADR 0259); none kept: the platform's apply. */
  app.get("/v1/admin/tax-rates", admins, async (req): Promise<{ rates: OrganisationTaxRate[] }> => ({
    rates: await withTenant(c.sql, { tenantId: req.user.tid }, (tx) => organisationTaxRates(tx)),
  }));
  app.put("/v1/admin/tax-rates", admins, async (req): Promise<{ rates: OrganisationTaxRate[] }> => {
    const { rates } = parseBody(SaveOrganisationTaxRates, req.body);
    const user = req.user;
    return withTenant(c.sql, { tenantId: user.tid }, async (tx) => {
      await saveOrganisationTaxRates(tx, user.tid, rates);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "payments.tax_rates_changed",
        details: { count: rates.length },
      });
      return { rates: await organisationTaxRates(tx) };
    });
  });
}
