import type { MarketplaceProvider, PayoutWithheld } from "@academy/contracts";
import type { Sql } from "../src/db/client.js";
import { HttpError } from "../src/errors.js";
import {
  marketplaceSettings,
  termsFor,
  type MarketplaceSettings,
  type OrganisationPaymentsRow,
} from "../src/payments/marketplace.js";
import { missingOf } from "../src/payments/marketplace-sellers.js";

/**
 * Preparing a payout run, as the admin console does it (ADR 0469). The portal no longer
 * prepares or schedules runs: the console does, in apps/api/src/marketplace-money.ts there. The
 * portal's tests still need prepared runs as input for what the portal does execute (release, the
 * providers' payers, the statements and balances), so this is the console's preparation as a test
 * stand-in, in the same way the other helpers write what the console writes (savePayouts,
 * saveException). It is not the portal's code and nothing in src uses it: what the console prepares is
 * held to the golden fixture (test/fixtures/payout-golden.json), not to this copy.
 */

/** What each organisation has available and not yet paid out, as of the cutoff. */
const unpaid = (sql: Sql, cutoff: string) => sql<{ tenantId: string; amountCents: number; currency: string }[]>`
  select tenant_id, sum(share_cents)::int as amount_cents, min(currency) as currency from marketplace_entries
  where payout_id is null and kind <> 'payout' and not settled and available_at <= ${cutoff}::text::timestamptz
  group by tenant_id having sum(share_cents) > 0`;

/** The providers that pay out by runs. */
export const RUN_PROVIDERS = [
  "manual",
  "stripe",
  "mollie",
  "mangopay",
  "adyen",
  "viva",
] as const satisfies readonly MarketplaceProvider[];
export type RunProvider = (typeof RUN_PROVIDERS)[number];

interface PayoutRoute {
  payoutProvider: MarketplaceProvider | null;
  stripeConnectedAccount: string | null;
  stripeConnectedStatus: { transfers?: boolean } | null;
  mollieOrganization: string | null;
  mollieStatus: { settlements?: boolean } | null;
  mangopayUserId: string | null;
  mangopayStatus: { userStatus?: string; kycLevel?: string; recipient?: string | null } | null;
  adyenAccountHolderId: string | null;
  adyenStatus: { payouts?: boolean } | null;
  vivaAccountId: string | null;
  vivaAccountKind: string | null;
  vivaStatus: { verified?: boolean } | null;
}
const readyAt = (provider: MarketplaceProvider, row: PayoutRoute | undefined | null) => {
  if (provider === "stripe") return !!row?.stripeConnectedStatus?.transfers;
  if (provider === "mollie") return !!row?.mollieOrganization && !!row.mollieStatus?.settlements;
  if (provider === "mangopay") {
    const s = row?.mangopayStatus;
    return !!row?.mangopayUserId && s?.userStatus === "ACTIVE" && s.kycLevel === "REGULAR" && s.recipient === "ACTIVE";
  }
  if (provider === "adyen") return !!row?.adyenAccountHolderId && !!row.adyenStatus?.payouts;
  if (provider === "viva")
    return !!row?.vivaAccountId && row.vivaAccountKind === "marketplace" && !!row.vivaStatus?.verified;
  return true;
};
const accountReason = {
  stripe: "stripe_account",
  mollie: "mollie_account",
  mangopay: "mangopay_account",
  adyen: "adyen_account",
  viva: "viva_account",
} as const;

function payoutProviderOf(
  m: Pick<MarketplaceSettings, "saleModel" | "payouts">,
  row:
    | (Pick<OrganisationPaymentsRow, "saleModel" | "providers" | "commissionBps" | "commissionFixedCents"> &
        PayoutRoute)
    | null,
): MarketplaceProvider | null {
  const allowed = termsFor(m, row).providers;
  if (row?.payoutProvider && allowed.includes(row.payoutProvider)) return row.payoutProvider;
  if (allowed.includes("stripe") && readyAt("stripe", row)) return "stripe";
  if (allowed.includes("mollie") && readyAt("mollie", row)) return "mollie";
  if (allowed.includes("mangopay") && readyAt("mangopay", row)) return "mangopay";
  if (allowed.includes("adyen") && readyAt("adyen", row)) return "adyen";
  if (allowed.includes("viva") && readyAt("viva", row)) return "viva";
  if (allowed.includes("manual")) return "manual";
  return allowed[0] ?? null;
}

type SellerFields = NonNullable<Parameters<typeof missingOf>[0]> & { tenantId: string };

async function missingByTenant(sql: Sql, ids: string[], required: Parameters<typeof missingOf>[1]) {
  const rows = ids.length
    ? await sql<SellerFields[]>`
        select tenant_id, legal_name, address_line1, postal_code, city, country, tax_number, vat_number, registration_number, iban
        from marketplace_sellers where tenant_id = any(${ids}::uuid[])`
    : [];
  const byTenant = new Map(rows.map((r) => [r.tenantId, r]));
  return new Map(ids.map((t) => [t, missingOf(byTenant.get(t) ?? null, required)]));
}

async function agreedTenants(sql: Sql, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await sql<
    { tenantId: string }[]
  >`select tenant_id from marketplace_sellers where tenant_id = any(${ids}::uuid[]) and self_billing_agreed_at is not null`;
  return new Set(rows.map((r) => r.tenantId));
}

/** Prepares a run of one provider. Returns its id and the organisations withheld for missing seller data. */
export async function prepareRun(
  sql: Sql,
  by: string | null,
  provider: RunProvider = "manual",
): Promise<{ runId: string; withheld: { tenantId: string; reasons: PayoutWithheld[] }[] }> {
  const m = await marketplaceSettings(sql);
  // The database's clock to the microsecond, as text (ADR 0520): an entry booked just before has
  // available_at = now() of its own statement, earlier than this. Node's new Date() is cut to the
  // millisecond, and may lag the database's clock too: an entry of the same millisecond stayed out.
  // Passed as text and cast in SQL: a parameter the server types timestamptz goes through a JS Date.
  const [clock] = await sql<{ cutoff: string }[]>`select now()::text as cutoff`;
  const cutoff = clock!.cutoff;
  const all = (await unpaid(sql, cutoff)).filter((o) => o.amountCents >= m.payouts.minimumCents);
  const rows = all.length
    ? await sql<(OrganisationPaymentsRow & PayoutRoute)[]>`
        select tenant_id, sale_model, providers, commission_bps, commission_fixed_cents, payout_provider, stripe_connected_account, stripe_connected_status,
          mollie_organization, mollie_status, mangopay_user_id, mangopay_status, adyen_account_holder_id, adyen_status,
          viva_account_id, viva_account_kind, viva_status
        from organisation_payments where tenant_id = any(${all.map((o) => o.tenantId)}::uuid[])`
    : [];
  const byTenant = new Map(rows.map((r) => [r.tenantId, r]));
  const owed = all.filter((o) => payoutProviderOf(m, byTenant.get(o.tenantId) ?? null) === provider);
  const ids = owed.map((o) => o.tenantId);
  const [missing, agreed] = await Promise.all([
    missingByTenant(sql, ids, m.payouts.sellerRequired),
    agreedTenants(sql, ids),
  ]);
  const needSelfBilling = m.payouts.statements === "self_billing";
  const withheld: { tenantId: string; reasons: PayoutWithheld[] }[] = [];
  const runId = await sql.begin(async (tx) => {
    const [run] = await tx<{ id: string }[]>`
      insert into marketplace_payout_runs (provider, cutoff, prepared_by) values (${provider}, ${cutoff}::text::timestamptz, ${by})
      on conflict do nothing returning id`;
    if (!run)
      throw new HttpError(409, "payout_run_open", "a payout run is waiting for release; release or cancel it first");
    for (const o of owed) {
      const notReady = !readyAt(provider, byTenant.get(o.tenantId));
      const reasons: PayoutWithheld[] = [
        ...(missing.get(o.tenantId) ?? []),
        ...(needSelfBilling && !agreed.has(o.tenantId) ? (["self_billing"] as const) : []),
        ...(notReady && provider !== "manual" ? [accountReason[provider]] : []),
      ];
      if (reasons.length) withheld.push({ tenantId: o.tenantId, reasons });
      await tx`insert into marketplace_payouts (run_id, tenant_id, amount_cents, currency, status, withheld)
        values (${run.id}, ${o.tenantId}, ${o.amountCents}, ${o.currency}, ${reasons.length ? "withheld" : "prepared"}, ${reasons}::text[])`;
    }
    return run.id;
  });
  return { runId, withheld };
}
