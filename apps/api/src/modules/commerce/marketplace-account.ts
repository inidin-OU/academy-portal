import type {
  ConnectedAccountView,
  MarketplaceProvider,
  MarketplaceStatementView,
  PayoutProviderRequest,
} from "@academy/contracts";
import type { z } from "zod";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { StripeError, type StripeConfig } from "../../payments/stripe.js";
import {
  marketplaceSettings,
  missingAtPlatform,
  offeredProviders,
  routeOf,
  termsOf,
} from "../../payments/marketplace.js";
import { balanceOf, entriesOf } from "../../payments/marketplace-balances.js";
import { sellerView } from "../../payments/marketplace-sellers.js";
import {
  accountStatus,
  createConnectedAccount,
  dashboardLink,
  onboardingLink,
  type ConnectedStatus,
} from "../../payments/stripe-connect.js";
import type { Commerce } from "./context.js";

// The organisation in the platform's marketplace (ADR 0205): its statement, and its connected
// account at Stripe for payouts.

/** Admin → Sales → Marktplatz-Abrechnung (ADR 0205): the organisation's terms, its balance and every entry. */
export async function statementView(c: Commerce, tenantId: string): Promise<MarketplaceStatementView> {
  const [r, m, terms] = await Promise.all([
    routeOf(c.sql, tenantId),
    marketplaceSettings(c.sql),
    termsOf(c.sql, tenantId),
  ]);
  const sellsThrough = r.route === "marketplace";
  return {
    sellsThrough,
    terms: r.allowed.marketplace
      ? {
          saleModel: terms.saleModel,
          commissionBps: terms.commissionBps,
          commissionFixedCents: terms.commissionFixedCents,
          holdDays: m.payouts.holdDays,
        }
      : null,
    balance: await balanceOf(c.sql, tenantId),
    entries: await entriesOf(c.sql, tenantId),
    seller: await withTenant(c.sql, { tenantId }, async (tx) => {
      const v = await sellerView(tx, c.sql, tenantId);
      return {
        complete: v.complete,
        missing: v.missing,
        selfBillingNeeded: v.selfBilling.needed && !v.selfBilling.agreedAt,
      };
    }),
  };
}

/**
 * Stripe's onboarding links last minutes. When one has expired, Stripe sends the browser to the
 * portal's sales page, signed in, where "Continue at Stripe" makes a fresh one (ADR 0337): no
 * address outside the portal hands out a link into the organisation's Stripe account.
 */
const refreshUrl = (config: Config) => `${config.webUrl}/admin/sales?stripe=refresh#payments`;
const returnUrl = (config: Config) => `${config.webUrl}/admin/sales?stripe=done#payments`;

/** The organisation's connected account and payout provider as stored. */
export async function connected(c: Commerce, tenantId: string) {
  const [row] = await c.sql<
    {
      stripeConnectedAccount: string | null;
      stripeConnectedStatus: ConnectedStatus | null;
      payoutProvider: MarketplaceProvider | null;
    }[]
  >`
      select stripe_connected_account, stripe_connected_status, payout_provider from organisation_payments where tenant_id = ${tenantId}`;
  return row ?? null;
}

/** The organisation's connected account as Stripe sees it now (stored for payout runs). */
export async function connectedView(c: Commerce, tenantId: string): Promise<ConnectedAccountView> {
  const [row, terms] = await Promise.all([connected(c, tenantId), termsOf(c.sql, tenantId)]);
  let status = row?.stripeConnectedStatus ?? null;
  if (row?.stripeConnectedAccount && c.config.stripe) {
    status = await accountStatus(c.config.stripe, row.stripeConnectedAccount).catch((err: unknown) => {
      c.log.warn({ err, tenantId }, "stripe connected account not read");
      return status;
    });
    if (status)
      await c.sql`update organisation_payments set stripe_connected_status = ${c.sql.json(status as never)} where tenant_id = ${tenantId}`;
  }
  // Only the providers the platform can run for the organisation's sale model.
  const providers = await offeredProviders(c.sql, c.config, tenantId);
  const allowed = (await routeOf(c.sql, tenantId)).allowed.marketplace && providers.includes("stripe");
  return {
    allowed,
    platformReady: Boolean(c.config.stripe),
    accountId: row?.stripeConnectedAccount ?? null,
    status,
    providers,
    missingAtPlatform: await missingAtPlatform(c.sql, c.config, tenantId),
    payoutProvider: row?.payoutProvider ?? null,
    saleModel: terms.saleModel,
  };
}

/** Makes the organisation's connected account at Stripe, with the host's choices for dashboard and losses. */
async function createAccount(c: Commerce, user: Claims, stripe: StripeConfig): Promise<string> {
  const [seller] = await withTenant(
    c.sql,
    { tenantId: user.tid },
    (tx) =>
      tx<{ country: string | null; legalName: string | null }[]>`select country, legal_name from marketplace_sellers`,
  );
  if (!seller?.country)
    throw new HttpError(409, "seller_country_missing", "enter the organisation's country in its seller data first");
  const [org] = await c.sql<{ name: string }[]>`select name from tenants where id = ${user.tid}`;
  const m = await marketplaceSettings(c.sql);
  const accountId = await createConnectedAccount(stripe, {
    tenantId: user.tid,
    name: seller.legalName ?? org!.name,
    email: user.email ?? null,
    country: seller.country,
    dashboard: m.payouts.stripe.dashboard,
    losses: m.payouts.stripe.losses,
  }).catch((err: unknown) => {
    c.log.error({ err }, "stripe connected account not created");
    throw new HttpError(
      502,
      "payment_provider",
      err instanceof StripeError ? err.message : "Stripe could not be reached",
    );
  });
  await c.sql`insert into organisation_payments (tenant_id, stripe_connected_account, stripe_connected_at) values (${user.tid}, ${accountId}, now())
        on conflict (tenant_id) do update set stripe_connected_account = excluded.stripe_connected_account, stripe_connected_at = excluded.stripe_connected_at`;
  await withTenant(c.sql, { tenantId: user.tid }, (tx) =>
    audit(tx, {
      tenantId: user.tid,
      actorId: user.sub,
      action: "marketplace.stripe_connected",
      details: { accountId },
    }),
  );
  return accountId;
}

/** Opens (or continues) Stripe's onboarding: the account is made once. */
export async function stripeOnboarding(c: Commerce, user: Claims): Promise<{ url: string }> {
  const view = await connectedView(c, user.tid);
  if (!view.allowed)
    throw new HttpError(409, "stripe_payouts_not_allowed", "the platform doesn't pay this organisation through Stripe");
  const stripe = c.config.stripe;
  if (!stripe) throw new HttpError(409, "stripe_not_configured", "the platform has no Stripe account");
  const accountId = view.accountId || (await createAccount(c, user, stripe));
  const url = await onboardingLink(stripe, accountId, {
    returnUrl: returnUrl(c.config),
    refreshUrl: refreshUrl(c.config),
  }).catch((err: unknown) => {
    c.log.error({ err }, "stripe onboarding link failed");
    throw new HttpError(502, "payment_provider", "Stripe could not be reached");
  });
  return { url };
}

/** A one-time link into the organisation's Express dashboard at Stripe. */
export async function stripeDashboard(c: Commerce, tenantId: string): Promise<{ url: string }> {
  const row = await connected(c, tenantId);
  if (!row?.stripeConnectedAccount || !c.config.stripe) throw notFound("connected account");
  const url = await dashboardLink(c.config.stripe, row.stripeConnectedAccount).catch((err: unknown) => {
    throw new HttpError(
      409,
      "stripe_dashboard_unavailable",
      err instanceof StripeError ? err.message : "Stripe could not be reached",
    );
  });
  return { url };
}

/** Where several providers are on: the one the organisation is paid through (null: the first that fits). */
export async function choosePayoutProvider(
  c: Commerce,
  user: Claims,
  provider: z.output<typeof PayoutProviderRequest>["provider"],
): Promise<ConnectedAccountView> {
  if (provider && !(await offeredProviders(c.sql, c.config, user.tid)).includes(provider))
    throw new HttpError(
      409,
      "payout_provider_not_allowed",
      "the platform doesn't pay this organisation through that provider",
    );
  await c.sql`insert into organisation_payments (tenant_id, payout_provider) values (${user.tid}, ${provider}) on conflict (tenant_id) do update set payout_provider = excluded.payout_provider`;
  await withTenant(c.sql, { tenantId: user.tid }, (tx) =>
    audit(tx, {
      tenantId: user.tid,
      actorId: user.sub,
      action: "marketplace.payout_provider_changed",
      details: { provider },
    }),
  );
  return connectedView(c, user.tid);
}
