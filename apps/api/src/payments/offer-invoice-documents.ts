/** Issues a Mollie course payment's sale and its corrections under the same payment lock. */
import type { Tx } from "../db/client.js";
import { documentDay, issueStamp } from "../time/company.js";
import { nextNumber } from "./invoice-numbers.js";
import { taxIn, type Buyer } from "./invoice-sale-terms.js";

/** The seller, original payment, and numbering used for its documents. */
interface Sale {
  id: string;
  tenantId: string;
  slug: string;
  amountCents: number;
  currency: string;
}
interface Original {
  number: string;
  issuedAt: Date;
  timeZone: string;
  taxCents: number;
  rateBps: number;
}

/** Keep the original parties, currency and tax rate when the net payment changes. */
async function correctSale(tx: Tx, sale: Sale, original: Original, reversed: number, zone: string) {
  const [booked] = await tx<{ gross: number; tax: number }[]>`select coalesce(sum(gross_cents),0)::int as gross,
    coalesce(sum(tax_cents),0)::int as tax from marketplace_invoices where corrected_payment_id = ${sale.id}`;
  const delta = -reversed - booked!.gross;
  if (!delta) return;
  const stamp = issueStamp(zone);
  const number = await nextNumber(
    tx,
    `org:${sale.tenantId}`,
    `INV-${sale.slug.toUpperCase().slice(0, 12)}`,
    stamp.year,
  );
  const tax = taxIn(sale.amountCents - reversed, original.rateBps) - original.taxCents - booked!.tax;
  await tx`insert into marketplace_invoices (corrected_payment_id, corrects_number, corrects_day, tenant_id, seller,
    number, buyer_name, buyer_email, buyer_address, buyer_country, buyer_vat_id, gross_cents, tax_cents, rate_bps, currency, note, issued_at, time_zone)
    select ${sale.id}, number, ${documentDay(original.timeZone, original.issuedAt)}, tenant_id, seller,
    ${number}, buyer_name, buyer_email, buyer_address, buyer_country, buyer_vat_id, ${delta}, ${tax}, rate_bps, currency, note, ${stamp.at}, ${stamp.zone}
    from marketplace_invoices where offer_payment_id = ${sale.id}`;
}

/** Locks the payment before reading the provider's recorded reversal, or issuing any document or number. */
export async function issueOfferDocuments(
  tx: Tx,
  sale: Sale,
  buyer: Buyer,
  rate: { rateBps: number; note: string | null },
  zone: string,
) {
  const [payment] = await tx<{ refunded: boolean; reversedCents: number | null }[]>`select refunded, reversed_cents
    from course_offer_payments where id = ${sale.id} for update`;
  // A legacy reversed payment needs its actual refund amount on the next provider read.
  if (!payment || (payment.refunded && payment.reversedCents === null)) return null;
  let [original] = await tx<Original[]>`select number, issued_at, time_zone, tax_cents, rate_bps
    from marketplace_invoices where offer_payment_id = ${sale.id}`;
  if (!original) {
    const stamp = issueStamp(zone);
    const number = await nextNumber(
      tx,
      `org:${sale.tenantId}`,
      `INV-${sale.slug.toUpperCase().slice(0, 12)}`,
      stamp.year,
    );
    [original] = await tx<
      Original[]
    >`insert into marketplace_invoices (offer_payment_id, tenant_id, seller, number, buyer_name,
      buyer_email, buyer_address, buyer_country, buyer_vat_id, gross_cents, tax_cents, rate_bps, currency, note, issued_at, time_zone)
      values (${sale.id}, ${sale.tenantId}, 'organisation', ${number}, ${buyer.name}, ${buyer.email}, ${buyer.address}, ${buyer.country}, ${buyer.vatId},
        ${sale.amountCents}, ${taxIn(sale.amountCents, rate.rateBps)}, ${rate.rateBps}, ${sale.currency}, ${rate.note}, ${stamp.at}, ${stamp.zone})
      returning number, issued_at, time_zone, tax_cents, rate_bps`;
  }
  await correctSale(tx, sale, original!, payment.reversedCents ?? 0, zone);
  return { number: original!.number };
}
