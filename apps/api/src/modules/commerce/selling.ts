import type { OwnProvider, PaymentOptions, PublicCourseDetail } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { getSettingsRow, stripeFor } from "../../payments/settings.js";
import { vatNoteOf, vatOfStripeSettings, type VatKind } from "../../payments/vat-note.js";
import { marketplaceSettings, routeOf, termsOf } from "../../payments/marketplace.js";
import { ownProviderOf } from "../../payments/own-providers.js";
import { accountOfUser, recordAcceptance } from "../../legal/acceptances.js";
import { termsAccepted } from "../organisation/contracts.js";
import { marketplaceBlock } from "../organisation/contract-duties.js";
import type { Commerce } from "./context.js";
import { marketplaceRefused, type Org } from "./items.js";
import { organisationConfirmations } from "./withdrawal-confirmations.js";

// How an organisation sells: through the platform's marketplace or on its own account, with which
// provider, and what that means for the buyer (seller, VAT, confirmations, Klarna).

/** Who a buyer contracts with (ADR 0250): the platform only when it resells through its marketplace. */
export const sellerOf = async (sql: Sql, tenantId: string): Promise<PublicCourseDetail["seller"]> =>
  (await routeOf(sql, tenantId)).route === "marketplace" && (await termsOf(sql, tenantId)).saleModel === "resale"
    ? "platform"
    : "organisation";

/**
 * Whether buying digital content asks for the two separate confirmations (ADR 0285): always when
 * the platform sells (resale), else by the organisation's seat and choice.
 */
export const twoStepOf = async (sql: Sql, tenantId: string): Promise<boolean> =>
  (await sellerOf(sql, tenantId)) === "platform" || (await organisationConfirmations(sql, tenantId)).apply;

/**
 * Which versions of the texts applied to an order (ADR 0286): the platform's terms and the
 * seller's terms of sale and withdrawal information, recorded once the order exists.
 */
export const accepted = async (
  c: Pick<Commerce, "sql" | "config">,
  o: Org,
  item: { title: string },
  buyer: { id: string; locale?: string | null },
  orderId: string,
) =>
  recordAcceptance(c.sql, {
    accountId: await accountOfUser(c.sql, buyer.id),
    kind: "order",
    refId: orderId,
    title: item.title,
    seller: { tenantId: o.id, resale: (await sellerOf(c.sql, o.id)) === "platform" },
    locale: buyer.locale ?? null,
    webUrl: c.config.webUrl,
  });

/** What a price says about VAT (ADR 0287), from how the organisation set up tax. */
export const vatOf = (c: Pick<Commerce, "sql" | "config">, tenantId: string, kind: VatKind) =>
  vatNoteOf(c.sql, c.config, { tenantId, kind });

/** Selling through the marketplace waits for the Terms for Organisations and may be suspended (ADR 0260, 0267). */
export async function assertSellingOpen(sql: Sql, tenantId: string) {
  const block = await marketplaceBlock(sql, tenantId, termsAccepted);
  if (block) throw marketplaceRefused(block);
}

/** The provider it sells with on its own account, where it is still ready; null where it no longer is. */
export async function ownProviderReady(c: Commerce, tenantId: string): Promise<OwnProvider | null> {
  const p = await ownProviderOf(c.sql, tenantId);
  return (await c.ownReady[p]?.(tenantId)) ? p : null;
}

/**
 * The Stripe account a new order of an organisation goes to: its own (Admin → Sales), or the
 * platform's as a marketplace (ADR 0200). Its own only while it sells with Stripe (ADR 0259).
 */
export async function stripeOf(c: Commerce, tenantId: string) {
  const { route } = await routeOf(c.sql, tenantId);
  if (route === "own" && (await ownProviderOf(c.sql, tenantId)) !== "stripe") return null;
  return withTenant(c.sql, { tenantId }, (tx) => stripeFor(tx, tenantId, c.keyring, c.config, route));
}

/** The provider the organisation chose to be paid through, where it can; else the first in the platform's order that can. */
function chosenProvider(
  row: { payoutProvider: string | null } | undefined,
  ready: Partial<Record<string, boolean>>,
  order: string[],
) {
  const choice = row?.payoutProvider && row.payoutProvider !== "manual" ? row.payoutProvider : null;
  return choice ? (ready[choice] ? choice : null) : order.find((p) => ready[p]);
}

/**
 * The provider other than Stripe that takes an organisation's marketplace payment: the one the
 * organisation chose where it can, else the first in the platform's order that can; null leaves
 * it to Stripe.
 */
export async function marketplaceProvider(c: Commerce, tenantId: string, currency: string) {
  const [viaMollie, viaMangopay, viaAdyen, viaViva] = await Promise.all([
    c.mollie.candidate(tenantId),
    c.mangopay.candidate(tenantId, currency),
    c.adyen.candidate(tenantId, currency),
    c.viva.candidate(tenantId, currency),
  ]);
  const terms = (viaMollie ?? viaMangopay ?? viaAdyen ?? viaViva)?.terms;
  if (!terms) return null;
  const [row] = await c.sql<{ payoutProvider: string | null; stripeCharges: boolean | null }[]>`
      select payout_provider, (stripe_connected_status->>'charges')::boolean as stripe_charges from organisation_payments where tenant_id = ${tenantId}`;
  const ready: Partial<Record<string, boolean>> = {
    stripe: !!c.config.stripe && (terms.saleModel === "resale" || !!row?.stripeCharges),
    mollie: !!viaMollie,
    mangopay: !!viaMangopay,
    adyen: !!viaAdyen,
    viva: !!viaViva,
  };
  const chosen = chosenProvider(row, ready, terms.providers);
  if (chosen === "mollie") return { provider: "mollie" as const, pick: viaMollie! };
  if (chosen === "mangopay") return { provider: "mangopay" as const, pick: viaMangopay! };
  if (chosen === "adyen") return { provider: "adyen" as const, pick: viaAdyen! };
  if (chosen === "viva") return { provider: "viva" as const, pick: viaViva! };
  return null;
}
export type MarketplacePick = Awaited<ReturnType<typeof marketplaceProvider>>;

/** Whether a buyer can pay with Klarna, and whether Academy asks for their address for it (own Mollie: ADR 0268). */
export async function klarnaOf(c: Commerce, tenantId: string): Promise<PaymentOptions["klarna"]> {
  if ((await routeOf(c.sql, tenantId)).route === "own") {
    if ((await c.mollie.ownPick(tenantId))?.klarna) return { address: true };
    // On Viva's or Adyen's page, with the order's lines: no address asked (ADR 0271, 0273).
    return (await c.viva.ownPick(tenantId))?.klarna || (await c.adyen.ownPick(tenantId))?.klarna
      ? { address: false }
      : null;
  }
  const via = (await marketplaceSettings(c.sql)).payouts.klarna;
  if (via.length === 0) return null;
  const provider = (await marketplaceProvider(c, tenantId, "eur"))?.provider ?? (c.config.stripe ? "stripe" : null);
  if (!provider || !via.includes(provider)) return null;
  return { address: provider === "mollie" || provider === "mangopay" };
}

/** Whether the organisation can take payments now. */
export async function hasPayments(c: Commerce, tenantId: string) {
  const { route } = await routeOf(c.sql, tenantId);
  // Selling through the marketplace needs the Terms for Organisations accepted (ADR 0260).
  if (route === "marketplace")
    return (
      (Boolean(c.config.stripe) || (await marketplaceProvider(c, tenantId, "eur")) !== null) &&
      (await marketplaceBlock(c.sql, tenantId, termsAccepted)) === null
    );
  return route === "own" && (await ownProviderReady(c, tenantId)) !== null;
}

/** The organisation's connected account, when it takes payments, and the charge the host chose (ADR 0205). */
export async function agencyAccount(
  sql: Sql,
  tenantId: string,
): Promise<{ account: string; charge: "direct" | "destination" } | null> {
  const [row] = await sql<{ account: string | null; status: { charges?: boolean } | null }[]>`
      select stripe_connected_account as account, stripe_connected_status as status from organisation_payments where tenant_id = ${tenantId}`;
  if (!row?.account || !row.status?.charges) return null;
  return { account: row.account, charge: (await marketplaceSettings(sql)).payouts.stripe.agencyCharge };
}

/** How the signed-in person can pay this organisation (the web app offers payment on invoice when there is one). */
export async function paymentOptions(c: Commerce, tenantId: string): Promise<PaymentOptions> {
  const row = await withTenant(c.sql, { tenantId }, (tx) => getSettingsRow(tx));
  const { route } = await routeOf(c.sql, tenantId);
  return {
    checkout: await hasPayments(c, tenantId),
    // Payment on invoice runs on Stripe Invoicing: only while the organisation sells with its own Stripe.
    invoice:
      row?.invoicePayment && route === "own" && (await ownProviderOf(c.sql, tenantId)) === "stripe"
        ? { dueDays: row.invoiceDueDays, access: row.invoiceAccess, vat: vatOfStripeSettings(row) }
        : null,
    klarna: route ? await klarnaOf(c, tenantId) : null,
  };
}
