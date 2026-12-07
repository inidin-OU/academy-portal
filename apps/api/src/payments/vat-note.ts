import type { PriceVat } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Config } from "../config.js";
import { marketplaceSettings, routeOf, termsOf } from "./marketplace.js";
import { ownProviderOf } from "./own-providers.js";
import { getSettingsRow } from "./settings.js";

/**
 * What a seller's prices say about VAT (ADR 0287), read from how it set up tax; nothing is decided
 * here that the checkout and the invoices don't already do:
 *
 * - The organisation on its own Stripe: none with `small_business` (its `vat_note` as the reason),
 *   by country with Stripe Tax, else included.
 * - The organisation on its own Mollie, Viva or Adyen: Academy calculates with its own rates, else
 *   the platform's (`rateFor`); none where it charges no VAT as a seller (`marketplace_sellers`).
 * - The marketplace: the platform's settings. Where Academy invoices, its rates (the
 *   organisation's own first when it sells as agency); where Stripe does, the platform's Stripe Tax,
 *   except on the organisation's connected account, where Stripe calculates none.
 * - The platform's own sales (Pro, a course on request): its Stripe Tax.
 */

export type VatKind = "course" | "live" | "mentoring";

export interface RateRow {
  country: string;
  kind: string;
  rateBps: number;
  note: string | null;
}

const INCLUDED: PriceVat = { mode: "included", reason: null };
const BY_COUNTRY: PriceVat = { mode: "included_by_country", reason: null };
const reasonOf = (note: string | null | undefined) => note?.trim() || null;

/**
 * The rate a buyer from `country` pays, as `rateFor` picks it: country and kind, the country for any
 * kind, any country for the kind, then any; none of them, nothing (0).
 */
function effective(rows: RateRow[], country: string, kind: VatKind): RateRow | null {
  const fits = rows.filter((r) => (r.country === country || r.country === "*") && (r.kind === kind || r.kind === "*"));
  fits.sort(
    (a, b) => Number(a.country === "*") - Number(b.country === "*") || Number(a.kind === "*") - Number(b.kind === "*"),
  );
  return fits[0] ?? null;
}

/**
 * A table of rates for a kind of sale: none when every rate a buyer can get is 0 (with the note of
 * the rates as the reason, the one for any other country first), by country when they differ,
 * else included. No rates at all: Academy charges none (`rateFor` gives 0), so none.
 */
export function vatOfRates(rows: RateRow[], kind: VatKind): PriceVat {
  const countries = [
    "*",
    ...new Set(rows.filter((r) => r.country !== "*" && (r.kind === kind || r.kind === "*")).map((r) => r.country)),
  ];
  const rates = countries.map((c) => effective(rows, c, kind));
  const bps = new Set(rates.map((r) => r?.rateBps ?? 0));
  if (bps.size === 1 && bps.has(0))
    return { mode: "none", reason: reasonOf(rates.find((r) => reasonOf(r?.note))?.note) };
  return bps.size > 1 ? BY_COUNTRY : INCLUDED;
}

/** The organisation's own Stripe settings: no VAT as a small business, Stripe Tax by country. */
export function vatOfStripeSettings(
  row: { smallBusiness: boolean; automaticTax: boolean; vatNote: string | null } | undefined,
): PriceVat {
  if (row?.smallBusiness) return { mode: "none", reason: reasonOf(row.vatNote) };
  return row?.automaticTax ? BY_COUNTRY : INCLUDED;
}

/** The platform's Stripe: Stripe Tax by the buyer's country, else included. */
export const vatOfPlatform = (config: Pick<Config, "stripe">): PriceVat =>
  config.stripe?.automaticTax ? BY_COUNTRY : INCLUDED;

/** Academy's rates for a sale in the organisation's name: its own where it keeps any, else the platform's (as `rateFor`). */
async function organisationRates(sql: Sql, tenantId: string, kind: VatKind): Promise<PriceVat> {
  const own = await withTenant(sql, { tenantId }, async (tx) => {
    const [seller] = await tx<
      { chargesVat: boolean; vatNote: string | null }[]
    >`select charges_vat, vat_note from marketplace_sellers where tenant_id = ${tenantId}`;
    if (seller && !seller.chargesVat) return { mode: "none", reason: reasonOf(seller.vatNote) } satisfies PriceVat;
    const rows = await tx<RateRow[]>`select country, kind, rate_bps, note from organisation_tax_rates`;
    return rows.length ? vatOfRates(rows, kind) : null;
  });
  return own ?? platformRates(sql, kind);
}

async function platformRates(sql: Sql, kind: VatKind): Promise<PriceVat> {
  return vatOfRates(await sql<RateRow[]>`select country, kind, rate_bps, note from marketplace_tax_rates`, kind);
}

/**
 * What the prices of a seller say about VAT. `own`: the sale always goes to the organisation's own
 * account, whichever way it sells otherwise (course offers, payment on invoice).
 */
export async function vatNoteOf(
  sql: Sql,
  config: Pick<Config, "stripe">,
  seller: "platform" | { tenantId: string; kind: VatKind; own?: boolean },
): Promise<PriceVat> {
  if (seller === "platform") return vatOfPlatform(config);
  const { tenantId, kind } = seller;
  const route = seller.own ? "own" : (await routeOf(sql, tenantId)).route;
  if (route === "own") {
    if ((await ownProviderOf(sql, tenantId)) === "stripe")
      return vatOfStripeSettings(await withTenant(sql, { tenantId }, (tx) => getSettingsRow(tx)));
    return organisationRates(sql, tenantId, kind);
  }
  if (route !== "marketplace") return INCLUDED;
  const terms = await termsOf(sql, tenantId);
  if ((await marketplaceSettings(sql)).payouts.invoicing === "academy")
    return terms.saleModel === "agency" ? organisationRates(sql, tenantId, kind) : platformRates(sql, kind);
  // Stripe invoices: on the organisation's connected account Stripe calculates no tax (payments/stripe.ts).
  if (terms.saleModel === "agency" && terms.providers.includes("stripe")) {
    const [row] = await sql<{ account: string | null; status: { charges?: boolean } | null }[]>`
      select stripe_connected_account as account, stripe_connected_status as status from organisation_payments where tenant_id = ${tenantId}`;
    if (row?.account && row.status?.charges) return INCLUDED;
  }
  return vatOfPlatform(config);
}
