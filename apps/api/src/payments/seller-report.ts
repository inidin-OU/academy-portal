import type { SellerQuarter, SellerReportRow, SellerReportView } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { companyYear, companyYearPeriod } from "../time/company.js";
import { inPeriodSql } from "../time/sql.js";
import { zoneOf } from "../time/zones.js";
import { marketplaceSettings } from "./marketplace.js";
import { missingOf, type SellerRow } from "./marketplace-sellers.js";
import { csvCell } from "./marketplace-documents.js";

/**
 * The yearly sellers' report (ADR 0205): per organisation and quarter what its marketplace
 * sales came to, what was paid or credited to it, the commission withheld, the tax in the sales and
 * the number of sales; with the seller's identity from its seller data. As CSV and as XML in the
 * OECD's structure for platforms' reporting (as DAC7 uses it in the EU). Whether and where to file
 * it is the host's decision; Academy only supplies the figures.
 */

const empty = (): SellerQuarter => ({ grossCents: 0, considerationCents: 0, feesCents: 0, taxCents: 0, activities: 0 });

/** The year a sellers' report is for unless one is asked for: the company's year before this one. */
export const defaultReportYear = (): number => companyYear() - 1;

/**
 * One organisation's report for a year (the platform's DAC7 filing is the host's own business, outside the portal).
 * Its year and quarters are the company's (ADR 0535, stage 3): the platform reports, so a sale at 23:30 in Paris on
 * 30 June counts in the third quarter.
 */
export async function sellerReport(sql: Sql, year: number, tenantId: string): Promise<SellerReportView> {
  const zone = zoneOf("company");
  // The movements of sales: sales, opening balances, refunds and disputes (not payouts, not settlements).
  const rows = await sql<
    {
      tenantId: string;
      quarter: number;
      gross: number;
      tax: number;
      fees: number;
      consideration: number;
      activities: number;
      currency: string;
    }[]
  >`
    select e.tenant_id, extract(quarter from e.occurred_at at time zone ${zone})::int as quarter,
      sum(e.gross_cents)::int as gross, sum(e.tax_cents)::int as tax, sum(e.commission_cents)::int as fees,
      sum(e.share_cents)::int as consideration,
      count(distinct e.order_id) filter (where e.kind in ('sale', 'opening') and o.status is distinct from 'refunded')::int as activities,
      min(e.currency) as currency
    from marketplace_entries e left join orders o on o.id = e.order_id
    where e.kind in ('sale', 'opening', 'refund', 'dispute', 'dispute_won')
      and ${inPeriodSql(sql, "e.occurred_at", companyYearPeriod(year))}
      and e.tenant_id = ${tenantId}
    group by e.tenant_id, 2`;
  const ids = [...new Set(rows.map((r) => r.tenantId))];
  if (!ids.length) return { year, currentYear: companyYear(), sellers: [] };
  const m = await marketplaceSettings(sql);
  const tenants = await sql<
    { id: string; slug: string; name: string }[]
  >`select id, slug, name from tenants where id = any(${ids}::uuid[])`;
  const sellers = await sql<SellerRow[]>`select * from marketplace_sellers where tenant_id = any(${ids}::uuid[])`;
  const bySeller = new Map(sellers.map((s) => [s.tenantId, s]));
  const report: SellerReportRow[] = tenants.map((t) => {
    const s = bySeller.get(t.id) ?? null;
    const quarters = [empty(), empty(), empty(), empty()] as SellerReportRow["quarters"];
    let currency = "eur";
    for (const r of rows.filter((x) => x.tenantId === t.id)) {
      quarters[r.quarter - 1] = {
        grossCents: r.gross,
        considerationCents: r.consideration,
        feesCents: r.fees,
        taxCents: r.tax,
        activities: r.activities,
      };
      currency = r.currency;
    }
    return {
      tenantId: t.id,
      slug: t.slug,
      name: t.name,
      legalName: s?.legalName ?? null,
      country: s?.country ?? null,
      vatNumber: s?.vatNumber ?? null,
      registrationNumber: s?.registrationNumber ?? null,
      taxNumberHint: s?.taxNumberHint ?? null,
      ibanHint: s?.ibanHint ?? null,
      missing: missingOf(s, m.payouts.sellerRequired),
      currency,
      quarters,
    };
  });
  report.sort((a, b) => a.name.localeCompare(b.name));
  return { year, currentYear: companyYear(), sellers: report };
}

const euros = (c: number) => (c / 100).toFixed(2);

/** The report as CSV: the organisation's own copy, tax number and IBAN only as hints. */
export async function sellerReportCsv(view: SellerReportView): Promise<string> {
  const head = [
    "year",
    "organisation",
    "legal_name",
    "country",
    "tax_number",
    "vat_number",
    "registration_number",
    "iban",
    "currency",
  ];
  for (const q of [1, 2, 3, 4])
    head.push(`q${q}_gross`, `q${q}_consideration`, `q${q}_fees`, `q${q}_tax`, `q${q}_activities`);
  const lines = [head.join(";")];
  for (const s of view.sellers) {
    const cells = [
      view.year,
      s.name,
      s.legalName,
      s.country,
      s.taxNumberHint,
      s.vatNumber,
      s.registrationNumber,
      s.ibanHint,
      s.currency.toUpperCase(),
    ].map(csvCell);
    // Amounts as plain numbers (a minus sign is no formula here).
    for (const q of s.quarters)
      cells.push(
        euros(q.grossCents),
        euros(q.considerationCents),
        euros(q.feesCents),
        euros(q.taxCents),
        String(q.activities),
      );
    lines.push(cells.join(";"));
  }
  return "\uFEFF" + lines.join("\n") + "\n";
}
