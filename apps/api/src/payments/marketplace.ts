import type { MarketplacePayouts, MarketplaceProvider, SaleModel } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { operatorSettings } from "../operator/operator.js";

/**
 * Which way an organisation takes payments (ADR 0200): with its own Stripe account (Admin → Sales),
 * or through the platform's account when the platform runs as a marketplace. The marketplace is off
 * until a platform administrator switches it on; while it is on, the platform's defaults and
 * exceptions per organisation say which ways an organisation may use, and the organisation picks
 * one when both are allowed. How the money reaches organisations (ADR 0205): the sale model, the
 * providers and the payout settings below, with exceptions per organisation. The payout runs come
 * in later steps; until then the platform takes the money in like its own sales.
 */
export type PaymentRoute = "own" | "marketplace";

export interface MarketplaceSettings {
  enabled: boolean;
  allowOwn: boolean;
  allowMarketplace: boolean;
  enabledBy: string | null;
  enabledAt: Date | null;
  updatedAt: Date;
  saleModel: SaleModel | null;
  payouts: MarketplacePayouts;
}

export interface OrganisationPaymentsRow {
  tenantId: string;
  allowOwn: boolean | null;
  allowMarketplace: boolean | null;
  saleModel: SaleModel | null;
  providers: MarketplaceProvider[] | null;
  commissionBps: number | null;
  commissionFixedCents: number | null;
  exceptionNote: string | null;
  exceptionAt: Date | null;
  route: PaymentRoute | null;
}

/** The terms an organisation sells on through the marketplace: the platform's defaults with its exception. */
export interface MarketplaceTerms {
  /** Platforms that switched the marketplace on before ADR 0205 have no model yet: their sales are booked as resale. */
  saleModel: SaleModel;
  providers: MarketplaceProvider[];
  commissionBps: number;
  commissionFixedCents: number;
}
export function termsFor(
  m: Pick<MarketplaceSettings, "saleModel" | "payouts">,
  row: Pick<OrganisationPaymentsRow, "saleModel" | "providers" | "commissionBps" | "commissionFixedCents"> | null,
): MarketplaceTerms {
  return {
    saleModel: row?.saleModel ?? m.saleModel ?? "resale",
    providers: row?.providers ?? m.payouts.providers,
    commissionBps: row?.commissionBps ?? m.payouts.commission.bps,
    commissionFixedCents: row?.commissionFixedCents ?? m.payouts.commission.fixedCents,
  };
}

/** The commission on a sale's net price, never more than the price. */
export const commissionOf = (netCents: number, t: Pick<MarketplaceTerms, "commissionBps" | "commissionFixedCents">) =>
  Math.max(0, Math.min(netCents, Math.round((netCents * t.commissionBps) / 10000) + t.commissionFixedCents));

export interface ResolvedRoute {
  marketplace: boolean;
  allowed: { own: boolean; marketplace: boolean };
  /** Whether an exception for this organisation decides instead of the defaults. */
  exception: boolean;
  choice: PaymentRoute | null;
  /** The way it sells now, or null when none is allowed. */
  route: PaymentRoute | null;
}

interface MarketplaceRow {
  enabled: boolean;
  allowOwn: boolean;
  allowMarketplace: boolean;
  enabledBy: string | null;
  enabledAt: Date | null;
  updatedAt: Date;
  saleModel: SaleModel | null;
  providers: MarketplaceProvider[];
  stripeDashboard: MarketplacePayouts["stripe"]["dashboard"];
  stripeLosses: MarketplacePayouts["stripe"]["losses"];
  stripeAgencyCharge: MarketplacePayouts["stripe"]["agencyCharge"];
  commissionBps: number;
  commissionFixedCents: number;
  stripeFeesBy: MarketplacePayouts["commission"]["providerFeesBy"];
  holdDays: number;
  payoutInterval: MarketplacePayouts["interval"];
  payoutMinimumCents: number;
  payoutRelease: MarketplacePayouts["release"];
  refundCommission: MarketplacePayouts["refundCommission"];
  disputeCostsBy: MarketplacePayouts["disputeCostsBy"];
  claimDays: number;
  refundLimitBuyer: number;
  refundLimitOrganisation: number;
  refundLimitDays: number;
  statements: MarketplacePayouts["statements"];
  sellerRequired: MarketplacePayouts["sellerRequired"];
  payoutDebtorName: string | null;
  payoutDebtorIban: string | null;
  payoutDebtorBic: string | null;
  invoicing: MarketplacePayouts["invoicing"];
  klarna: MarketplacePayouts["klarna"];
  issuerName: string | null;
  issuerAddress: string | null;
  issuerVatNumber: string | null;
  issuerRegistration: string | null;
}

export async function marketplaceSettings(sql: Sql): Promise<MarketplaceSettings> {
  const [r] = await sql<MarketplaceRow[]>`select * from platform_marketplace`;
  const m = r!;
  // A single instance has no marketplace between organisations (ADR 0269): its organisation sells on its own account.
  const single = (await operatorSettings(sql)).operationMode === "single";
  return {
    enabled: m.enabled && !single,
    allowOwn: m.allowOwn,
    allowMarketplace: m.allowMarketplace,
    enabledBy: m.enabledBy,
    enabledAt: m.enabledAt,
    updatedAt: m.updatedAt,
    saleModel: m.saleModel,
    payouts: {
      providers: m.providers,
      stripe: { dashboard: m.stripeDashboard, losses: m.stripeLosses, agencyCharge: m.stripeAgencyCharge },
      commission: { bps: m.commissionBps, fixedCents: m.commissionFixedCents, providerFeesBy: m.stripeFeesBy },
      holdDays: m.holdDays,
      interval: m.payoutInterval,
      minimumCents: m.payoutMinimumCents,
      release: m.payoutRelease,
      refundCommission: m.refundCommission,
      disputeCostsBy: m.disputeCostsBy,
      claimDays: m.claimDays,
      statements: m.statements,
      refundLimit: { buyer: m.refundLimitBuyer, organisation: m.refundLimitOrganisation, days: m.refundLimitDays },
      sellerRequired: m.sellerRequired,
      payoutAccount:
        m.payoutDebtorName && m.payoutDebtorIban
          ? { name: m.payoutDebtorName, iban: m.payoutDebtorIban, bic: m.payoutDebtorBic }
          : null,
      invoicing: m.invoicing,
      klarna: m.klarna,
      issuer: m.issuerName
        ? {
            name: m.issuerName,
            address: m.issuerAddress ?? "",
            vatNumber: m.issuerVatNumber,
            registrationNumber: m.issuerRegistration,
          }
        : null,
    },
  };
}

export function resolveRoute(
  m: Pick<MarketplaceSettings, "enabled" | "allowOwn" | "allowMarketplace">,
  row: Pick<OrganisationPaymentsRow, "allowOwn" | "allowMarketplace" | "route"> | null,
): ResolvedRoute {
  // Whether the ways an organisation may use come from an exception.
  const exception = m.enabled && !!row && (row.allowOwn !== null || row.allowMarketplace !== null);
  // Without the marketplace every organisation sells with its own account only.
  const allowed = m.enabled
    ? { own: row?.allowOwn ?? m.allowOwn, marketplace: row?.allowMarketplace ?? m.allowMarketplace }
    : { own: true, marketplace: false };
  const choice = row?.route ?? null;
  const route = choice && allowed[choice] ? choice : allowed.own ? "own" : allowed.marketplace ? "marketplace" : null;
  return { marketplace: m.enabled, allowed, exception, choice, route };
}

export async function routeOf(sql: Sql, tenantId: string): Promise<ResolvedRoute> {
  const [row] = await sql<
    OrganisationPaymentsRow[]
  >`select allow_own, allow_marketplace, route from organisation_payments where tenant_id = ${tenantId}`;
  return resolveRoute(await marketplaceSettings(sql), row ?? null);
}

/** The terms a new marketplace order of the organisation is sold on (ADR 0205). */
/** The platform's accounts with the providers, as far as offering them depends on them. */
export interface ProviderAccounts {
  stripe: unknown;
  mollie: { clientId?: string | null; clientSecret?: string | null } | null;
  mangopay: unknown;
  adyen: unknown;
  viva: { marketplace?: unknown; isv?: unknown } | null;
}

/**
 * Whether the platform can take payments or pay out through a provider for a sale model now
 * (ADR 0205): what a provider can't do isn't offered at all. The providers
 * other than Stripe need Academy's invoicing; Mollie's agency payments its Connect app, Viva's
 * the ISV account (resale its marketplace account); the manual way pays shares, so only with resale.
 */
export function providerOffered(
  accounts: ProviderAccounts,
  provider: MarketplaceProvider,
  saleModel: SaleModel,
  invoicing: MarketplacePayouts["invoicing"],
): boolean {
  if (provider === "stripe") return !!accounts.stripe;
  if (provider === "manual") return saleModel === "resale";
  if (invoicing !== "academy") return false;
  if (provider === "mollie")
    return (
      !!accounts.mollie && (saleModel === "resale" || (!!accounts.mollie.clientId && !!accounts.mollie.clientSecret))
    );
  if (provider === "viva") return !!(saleModel === "resale" ? accounts.viva?.marketplace : accounts.viva?.isv);
  return !!accounts[provider];
}

/** The providers an organisation can be offered: its terms' providers the platform can run for its sale model. */
export async function offeredProviders(
  sql: Sql,
  accounts: ProviderAccounts,
  tenantId: string,
): Promise<MarketplaceProvider[]> {
  const [m, terms] = await Promise.all([marketplaceSettings(sql), termsOf(sql, tenantId)]);
  return terms.providers.filter((p) => providerOffered(accounts, p, terms.saleModel, m.payouts.invoicing));
}

/**
 * The providers the platform offers the organisation for its marketplace (its terms name them, the
 * marketplace route is open to it) but can't run yet: an account, app or invoicing is missing in the
 * console. The portal says so instead of hiding them (PlatformNotSetUp).
 */
export async function missingAtPlatform(
  sql: Sql,
  accounts: ProviderAccounts,
  tenantId: string,
): Promise<MarketplaceProvider[]> {
  const [route, terms, offered] = await Promise.all([
    routeOf(sql, tenantId),
    termsOf(sql, tenantId),
    offeredProviders(sql, accounts, tenantId),
  ]);
  if (!route.allowed.marketplace) return [];
  return terms.providers.filter((p) => p !== "manual" && !offered.includes(p));
}

export async function termsOf(sql: Sql, tenantId: string): Promise<MarketplaceTerms> {
  const [row] = await sql<
    OrganisationPaymentsRow[]
  >`select sale_model, providers, commission_bps, commission_fixed_cents from organisation_payments where tenant_id = ${tenantId}`;
  return termsFor(await marketplaceSettings(sql), row ?? null);
}
