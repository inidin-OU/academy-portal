import type { FastifyInstance } from "fastify";
import {
  PayoutProviderRequest,
  type ConnectedAccountView,
  type MarketplaceStatementView,
  type OrganisationPayoutView,
} from "@academy/contracts";
import { parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { organisationPayouts } from "../../payments/marketplace-runs.js";
import { statementOf } from "../../payments/marketplace-payout-io.js";
import type { Commerce } from "./context.js";
import {
  choosePayoutProvider,
  connectedView,
  statementView,
  stripeDashboard,
  stripeOnboarding,
} from "./marketplace-account.js";
import { sendPdfAttachment } from "./marketplace-documents.js";
import { localeOfUser } from "./repo.js";
import { IdParams } from "./schemas.js";

/** Admin → Sales in the marketplace (ADR 0205): the statement, the payouts, and Stripe Connect for them. */
export function marketplaceAdminRoutes(app: FastifyInstance, c: Commerce) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };

  /** Admin → Sales → Marktplatz-Abrechnung (ADR 0205): the organisation's terms, its balance and every entry. */
  app.get("/v1/admin/marketplace/statement", admins, async (req): Promise<MarketplaceStatementView> =>
    statementView(c, req.user.tid),
  );

  /** The organisation's payouts from the marketplace, each with its statement (ADR 0205). */
  app.get("/v1/admin/marketplace/payouts", admins, async (req): Promise<{ payouts: OrganisationPayoutView[] }> => ({
    payouts: await organisationPayouts(c.sql, req.user.tid),
  }));

  app.get("/v1/admin/marketplace/payouts/:id/statement.pdf", admins, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const [me] = await localeOfUser(c.sql, req.user.sub);
    const pdf = await statementOf(
      { sql: c.sql, keyring: c.keyring, config: c.config },
      id,
      req.user.tid,
      me?.locale ?? null,
    );
    return sendPdfAttachment(reply, pdf);
  });

  // ── Stripe Connect for marketplace payouts (ADR 0205) ──

  app.get("/v1/admin/marketplace/stripe", admins, async (req): Promise<ConnectedAccountView> =>
    connectedView(c, req.user.tid),
  );

  /** Opens (or continues) Stripe's onboarding: the account is made once, with the host's choices for dashboard and losses. */
  app.post("/v1/admin/marketplace/stripe/connect", admins, async (req): Promise<{ url: string }> =>
    stripeOnboarding(c, req.user),
  );

  /** A one-time link into the organisation's Express dashboard at Stripe. */
  app.post("/v1/admin/marketplace/stripe/dashboard", admins, async (req): Promise<{ url: string }> =>
    stripeDashboard(c, req.user.tid),
  );

  /** Where several providers are on: the one the organisation is paid through (null: the first that fits). */
  app.put("/v1/admin/marketplace/payout-provider", admins, async (req): Promise<ConnectedAccountView> => {
    const { provider } = parseBody(PayoutProviderRequest, req.body);
    return choosePayoutProvider(c, req.user, provider);
  });
}
