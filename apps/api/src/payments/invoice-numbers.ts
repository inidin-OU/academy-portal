import type { Sql, Tx } from "../db/client.js";
import { zoneOf, zoneOfTenant } from "../time/zones.js";

/**
 * The numbers and the zone of the invoices Academy writes for the marketplace (ADR 0205; ADR 0535, stage 3): numbered
 * per seller and year, the year being that of the invoice's date in the zone it is issued in.
 */

/**
 * The zone a sale's invoice is dated and numbered in (ADR 0535, stage 3): the platform's own invoices (it resells) in
 * the company's zone; an organisation's own (it sells as agency or on its own account, the platform only writes the
 * invoice for it) in the organisation's zone, as its issuer. DECISION PENDING (the user's, ADR 0535 Z5 F1): the
 * organisation's zone until decided; the alternative is the company's zone for all.
 */
export async function saleInvoiceZone(
  sql: Sql | Tx,
  seller: "organisation" | "platform",
  tenantId: string,
): Promise<string> {
  // zone: customer – the organisation issues its own invoices (F1, decision pending)
  return seller === "organisation" ? zoneOfTenant(sql, tenantId) : zoneOf("company");
}

/**
 * The next number of a seller's invoices in a year: the year of the invoice's date in its zone (issueStamp), so an
 * invoice dated 1 January never carries the old year's number. A number is drawn only in the transaction that writes
 * its invoice: one that rolls back gives its number back, so none is lost or given twice.
 */
export async function nextNumber(sql: Sql | Tx, scope: string, prefix: string, year: number): Promise<string> {
  const [r] = await sql<{ last: number }[]>`
    insert into marketplace_invoice_numbers (scope, year, last) values (${scope}, ${year}, 1)
    on conflict (scope, year) do update set last = marketplace_invoice_numbers.last + 1 returning last`;
  return `${prefix}-${year}-${String(r!.last).padStart(5, "0")}`;
}
