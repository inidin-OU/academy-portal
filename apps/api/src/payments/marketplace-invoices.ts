/** Marketplace tax rates, sale invoices, printable documents and signed buyer links. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Locale, OrganisationTaxRate, TaxRate } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import type { Config } from "../config.js";
import { siteNameOf } from "../auth/invitations.js";
import { documentDay, issueStamp } from "../time/company.js";
import { marketplaceSettings } from "./marketplace.js";
import { taxIn, type Buyer } from "./invoice-sale-terms.js";
import { issueOfferDocuments } from "./offer-invoice-documents.js";
import { nextNumber, saleInvoiceZone } from "./invoice-numbers.js";

/**
 * Academy's own tax rates and invoices for the marketplace (ADR 0205). The host keeps
 * the rates (per country and kind, '*' for any other); no country's rules are built in. Prices are
 * gross: the tax is the rate's share of the price. Where the host lets Academy invoice, a paid
 * marketplace sale gets an invoice to the buyer in the seller's name (the organisation as agency,
 * the platform as reseller), numbered per seller and year; organisations selling as agency get the
 * platform's commission invoice once a month (commission-invoices.ts).
 */

export type TaxKind = TaxRate["kind"];

/** An organisation's own rates (ADR 0259), in its tenant transaction. */
export async function organisationTaxRates(tx: Tx): Promise<OrganisationTaxRate[]> {
  return tx<
    OrganisationTaxRate[]
  >`select country, kind, rate_bps, note from organisation_tax_rates order by country = '*', country, kind = '*', kind`;
}

export async function saveOrganisationTaxRates(tx: Tx, tenantId: string, rates: OrganisationTaxRate[]): Promise<void> {
  await tx`delete from organisation_tax_rates`;
  for (const r of rates) {
    await tx`insert into organisation_tax_rates (tenant_id, country, kind, rate_bps, note) values (${tenantId}, ${r.country}, ${r.kind}, ${r.rateBps}, ${r.note ?? null})
      on conflict (tenant_id, country, kind) do update set rate_bps = excluded.rate_bps, note = excluded.note`;
  }
}

/**
 * The most specific rate: country and kind, the country for any kind, any country for the kind,
 * then any. None: 0. With an organisation as seller its own rates apply where it keeps any (ADR
 * 0259), else the host's.
 */
export async function rateFor(
  sql: Sql,
  country: string | null,
  kind: TaxKind,
  sellerTenantId?: string,
): Promise<{ rateBps: number; note: string | null }> {
  const c = (country ?? "*").toUpperCase();
  if (sellerTenantId && kind !== "commission") {
    const own = await withTenant(sql, { tenantId: sellerTenantId }, async (tx) => {
      const [any] = await tx`select 1 from organisation_tax_rates limit 1`;
      if (!any) return null;
      const [r] = await tx<{ rateBps: number; note: string | null }[]>`
        select rate_bps, note from organisation_tax_rates
        where country in (${c}, '*') and kind in (${kind}, '*')
        order by (country = '*'), (kind = '*') limit 1`;
      return r ?? { rateBps: 0, note: null };
    });
    if (own) return own;
  }
  const [r] = await sql<{ rateBps: number; note: string | null }[]>`
    select rate_bps, note from marketplace_tax_rates
    where country in (${c}, '*') and kind in (${kind}, '*')
    order by (country = '*'), (kind = '*') limit 1`;
  return r ?? { rateBps: 0, note: null };
}

export { taxIn, type Buyer } from "./invoice-sale-terms.js";

/** The buyer as Stripe's Checkout collected them (the session's customer details). */
export function buyerOf(session: Record<string, unknown>): Buyer {
  const d = (session.customer_details ?? {}) as {
    name?: string;
    email?: string;
    address?: Record<string, string | null>;
    tax_ids?: { value?: string }[];
  };
  const a = d.address ?? {};
  const address = [a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(" "), a.state]
    .filter((v) => !!v)
    .join("\n");
  return {
    name: d.name ?? null,
    email: d.email ?? null,
    address: address || null,
    country: a.country ?? null,
    vatId: d.tax_ids?.[0]?.value ?? null,
  };
}

/**
 * A paid order's tax and invoice where Academy invoices: a marketplace sale where the host lets it,
 * and a sale on the organisation's own account with another provider than Stripe (ADR 0259). The
 * tax is by the seller's rates for the buyer's country (else the seller's), none where the
 * organisation as seller charges no VAT. Returns the tax, for the order. Once per order.
 */
export async function invoiceSale(sql: Sql, orderId: string, buyer: Buyer): Promise<{ taxCents: number } | null> {
  const [o] = await sql<
    {
      id: string;
      tenantId: string;
      amountCents: number;
      currency: string;
      saleModel: "agency" | "resale" | null;
      own: boolean;
      kind: TaxKind;
      slug: string;
    }[]
  >`
    select o.id, o.tenant_id, o.amount_cents, o.currency, o.sale_model, o.stripe_account = 'organisation' as own, t.slug,
      case when o.course_id is not null or o.course_title is not null then 'course' when o.live_session_id is not null then 'live' else 'mentoring' end as kind
    from orders o join tenants t on t.id = o.tenant_id
    where o.id = ${orderId} and ((o.sale_model is not null and o.stripe_account in ('platform', 'connected'))
      or (o.stripe_account = 'organisation' and o.payment_provider is not null and o.payment_provider <> 'stripe'))`;
  if (!o) return null;
  if (!o.own && (await marketplaceSettings(sql)).payouts.invoicing !== "academy") return null;
  const [existing] = await sql<
    { taxCents: number }[]
  >`select tax_cents from marketplace_invoices where order_id = ${o.id}`;
  if (existing) return existing;
  // The organisation sells: as agency, or on its own account.
  const agency = o.own || o.saleModel === "agency";
  const seller = await withTenant(sql, { tenantId: o.tenantId }, async (tx) => {
    const [s] = await tx<
      { country: string | null; chargesVat: boolean }[]
    >`select country, charges_vat from marketplace_sellers where tenant_id = ${o.tenantId}`;
    return s ?? null;
  });
  const noVat = agency && seller?.chargesVat === false;
  const rate = noVat
    ? { rateBps: 0, note: null }
    : await rateFor(sql, buyer.country ?? seller?.country ?? null, o.kind, agency ? o.tenantId : undefined);
  const taxCents = taxIn(o.amountCents, rate.rateBps);
  // zone: company – the invoice's date and the year of its number from one instant in its issuer's zone
  const stamp = issueStamp(await saleInvoiceZone(sql, agency ? "organisation" : "platform", o.tenantId));
  // One invoice and one number per order, also when the payment's webhook comes twice at once:
  // the order is locked, the number is drawn only when no invoice exists, in the same
  // transaction as the invoice, and the order carries the number of the invoice that was written.
  return sql.begin(async (tx) => {
    await tx`select id from orders where id = ${o.id} for update`;
    const [again] = await tx<
      { taxCents: number }[]
    >`select tax_cents from marketplace_invoices where order_id = ${o.id}`;
    if (again) return again;
    const number = agency
      ? await nextNumber(tx, `org:${o.tenantId}`, `INV-${o.slug.toUpperCase().slice(0, 12)}`, stamp.year)
      : await nextNumber(tx, "platform", "INV", stamp.year);
    await tx`
      insert into marketplace_invoices (order_id, tenant_id, seller, number, buyer_name, buyer_email, buyer_address, buyer_country, buyer_vat_id, gross_cents, tax_cents, rate_bps, currency, note, issued_at, time_zone)
      values (${o.id}, ${o.tenantId}, ${agency ? "organisation" : "platform"}, ${number}, ${buyer.name}, ${buyer.email}, ${buyer.address}, ${buyer.country}, ${buyer.vatId},
              ${o.amountCents}, ${taxCents}, ${rate.rateBps}, ${o.currency}, ${rate.note}, ${stamp.at}, ${stamp.zone})`;
    await tx`update orders set tax_cents = ${taxCents}, invoice_number = ${number} where id = ${o.id}`;
    return { taxCents };
  }) as Promise<{ taxCents: number }>;
}

/**
 * The invoice for a paid period of a course purchase through Mollie on the organisation's own
 * account (ADR 0270): in the organisation's name, by its rates for the buyer's country (else its
 * own), numbered with its sales. Once per payment; a payment of 0 (a voucher for all of it) too.
 */
export async function invoiceOfferPayment(
  sql: Sql,
  paymentId: string,
  buyer: Buyer,
): Promise<{ number: string } | null> {
  const [x] = await sql<{ id: string; tenantId: string; amountCents: number; currency: string; slug: string }[]>`
    select x.id, x.tenant_id, x.amount_cents, x.currency, t.slug
    from course_offer_payments x join course_offer_purchases p on p.id = x.purchase_id join tenants t on t.id = x.tenant_id
    where x.id = ${paymentId} and p.payment_provider = 'mollie'`;
  if (!x) return null;
  const seller = await withTenant(sql, { tenantId: x.tenantId }, async (tx) => {
    const [s] = await tx<
      { country: string | null; chargesVat: boolean }[]
    >`select country, charges_vat from marketplace_sellers where tenant_id = ${x.tenantId}`;
    return s ?? null;
  });
  const rate =
    seller?.chargesVat === false
      ? { rateBps: 0, note: null }
      : await rateFor(sql, buyer.country ?? seller?.country ?? null, "course", x.tenantId);
  const zone = await saleInvoiceZone(sql, "organisation", x.tenantId);
  return sql.begin((tx) => issueOfferDocuments(tx, x, buyer, rate, zone)) as Promise<{ number: string } | null>;
}

// ── The PDF ──

const require = createRequire(import.meta.url);
const FONTS = {
  regular: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf")),
  bold: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")),
};
const T: Record<"en" | "de", Record<string, string>> = {
  en: {
    invoice: "Invoice",
    commission: "Commission invoice",
    correction: "Corrective invoice",
    corrects: "Corrects invoice",
    credit: "Credit note",
    credits: "Corrects invoices",
    number: "Number",
    date: "Date",
    from: "From",
    to: "To",
    item: "Item",
    net: "Net",
    tax: "Tax",
    total: "Total",
    rate: "rate",
    vat: "VAT number",
    reg: "Registration",
  },
  de: {
    invoice: "Rechnung",
    commission: "Provisionsrechnung",
    correction: "Korrekturrechnung",
    corrects: "Korrigiert Rechnung",
    credit: "Gutschrift",
    credits: "Berichtigt Rechnungen",
    number: "Nummer",
    date: "Datum",
    from: "Von",
    to: "An",
    item: "Leistung",
    net: "Netto",
    tax: "Steuer",
    total: "Gesamt",
    rate: "Satz",
    vat: "USt-IdNr.",
    reg: "Register",
  },
};

export interface InvoiceParty {
  name: string;
  lines: string[];
  vatNumber?: string | null;
  registration?: string | null;
}

/** An invoice as PDF: one line of goods or services, gross with its tax, and the note. */
export async function invoicePdf(input: {
  locale: Locale | null;
  commission: boolean;
  /** A corrective invoice (ADR 0552): the invoice it corrects, its number and its date as printed on it. */
  corrects?: { number: string; day: string } | null;
  /** A credit note (ADR 0552 addendum): the invoices it corrects, as printed on it; empty for one without any. */
  credits?: { number: string; day: string }[] | null;
  number: string;
  issuedAt: Date;
  /** The zone the invoice was issued in: its date is the day there (its row's time_zone). */
  timeZone: string;
  from: InvoiceParty;
  to: InvoiceParty;
  item: string;
  grossCents: number;
  taxCents: number;
  rateBps: number;
  currency: string;
  notes: string[];
}): Promise<Uint8Array> {
  const t = T[input.locale === "de" ? "de" : "en"];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(FONTS.regular, { subset: true });
  const bold = await doc.embedFont(FONTS.bold, { subset: true });
  const money = (c: number) =>
    new Intl.NumberFormat(input.locale ?? "en", { style: "currency", currency: input.currency.toUpperCase() }).format(
      c / 100,
    );
  const page: PDFPage = doc.addPage([595, 842]);
  let y = 800;
  const text = (s: string, x: number, f: PDFFont = regular, size = 10) =>
    page.drawText(s, { x, y, size, font: f, color: rgb(0.06, 0.09, 0.16) });
  const right = (s: string, xRight: number, f: PDFFont = regular, size = 10) =>
    page.drawText(s, { x: xRight - f.widthOfTextAtSize(s, size), y, size, font: f });
  const line = (dy = 14) => {
    y -= dy;
  };
  text(
    input.credits ? t.credit! : input.corrects ? t.correction! : input.commission ? t.commission! : t.invoice!,
    50,
    bold,
    16,
  );
  line(24);
  text(`${t.number}: ${input.number}`, 50);
  text(`${t.date}: ${documentDay(input.timeZone, input.issuedAt)}`, 300);
  if (input.corrects) {
    line();
    text(`${t.corrects}: ${input.corrects.number} (${input.corrects.day})`, 50);
  }
  if (input.credits?.length) {
    line();
    text(`${t.credits}: ${input.credits.map((c) => `${c.number} (${c.day})`).join(", ")}`, 50);
  }
  line(22);
  text(t.from!, 50, bold);
  text(t.to!, 300, bold);
  line();
  const party = (p: InvoiceParty) => [
    p.name,
    ...p.lines,
    ...(p.vatNumber ? [`${t.vat}: ${p.vatNumber}`] : []),
    ...(p.registration ? [`${t.reg}: ${p.registration}`] : []),
  ];
  const from = party(input.from),
    to = party(input.to);
  for (let i = 0; i < Math.max(from.length, to.length); i++) {
    if (from[i]) text(from[i]!.slice(0, 45), 50);
    if (to[i]) text(to[i]!.slice(0, 45), 300);
    line();
  }
  line(12);
  text(t.item!, 50, bold, 9);
  right(t.net!, 400, bold, 9);
  right(`${t.tax} (${t.rate} ${(input.rateBps / 100).toLocaleString(input.locale ?? "en")} %)`, 480, bold, 9);
  right(t.total!, 545, bold, 9);
  line();
  text(input.item.slice(0, 50), 50, regular, 9);
  right(money(input.grossCents - input.taxCents), 400, regular, 9);
  right(money(input.taxCents), 480, regular, 9);
  right(money(input.grossCents), 545, regular, 9);
  line(24);
  text(t.total!, 50, bold, 11);
  right(money(input.grossCents), 545, bold, 11);
  line(22);
  for (const n of input.notes.filter(Boolean)) {
    text(n.slice(0, 110), 50, regular, 8);
    line(12);
  }
  return doc.save();
}

// ── Who issues, who receives, and the signed address of a buyer's invoice ──

/** What the invoice functions need: the database, and of the config the invoice key, mail and the cell. */
export type Deps = { sql: Sql; config: Pick<Config, "keys" | "mail" | "cell"> };

/** The platform as issuer, from its payout settings. */
export async function platformParty(deps: Deps): Promise<InvoiceParty> {
  const i = (await marketplaceSettings(deps.sql)).payouts.issuer;
  return {
    name: i?.name ?? siteNameOf(deps.config),
    lines: (i?.address ?? "").split("\n").filter(Boolean),
    vatNumber: i?.vatNumber,
    registration: i?.registrationNumber,
  };
}

/** The organisation from its seller data. */
export async function organisationParty(sql: Sql, tenantId: string): Promise<InvoiceParty> {
  return withTenant(sql, { tenantId }, async (tx) => {
    const [s] = await tx<
      {
        legalName: string | null;
        addressLine1: string | null;
        addressLine2: string | null;
        postalCode: string | null;
        city: string | null;
        country: string | null;
        vatNumber: string | null;
        registrationNumber: string | null;
      }[]
    >`
      select legal_name, address_line1, address_line2, postal_code, city, country, vat_number, registration_number from marketplace_sellers where tenant_id = ${tenantId}`;
    const [t] = await tx<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
    return {
      name: s?.legalName ?? t?.name ?? "",
      lines: [s?.addressLine1, s?.addressLine2, [s?.postalCode, s?.city].filter(Boolean).join(" "), s?.country].filter(
        (v): v is string => !!v,
      ),
      vatNumber: s?.vatNumber,
      registration: s?.registrationNumber,
    };
  });
}

const invoiceSig = (secret: string, id: string, exp: number) =>
  createHmac("sha256", secret).update(`marketplace-invoice:${id}:${exp}`).digest("base64url");

/** A buyer's invoice opens in the browser: its address is signed for that invoice and lasts a day. */
export async function invoiceUrl(deps: Deps, orderId: string): Promise<string | null> {
  const [inv] = await deps.sql<{ id: string }[]>`select id from marketplace_invoices where order_id = ${orderId}`;
  if (!inv) return null;
  return signedInvoiceUrl(deps, inv.id);
}

const signedInvoiceUrl = (deps: Deps, id: string) => {
  const exp = Math.floor(Date.now() / 1000) + 86400;
  return `${deps.config.cell.apiUrl}/v1/marketplace/invoices/${id}?exp=${exp}&sig=${invoiceSig(deps.config.keys.invoice.key, id, exp)}`;
};

/** The signed addresses of the invoices for course purchase payments (ADR 0270), by payment; none once the buyer is erased. */
export async function offerInvoiceUrls(deps: Deps, paymentIds: string[]): Promise<Map<string, string>> {
  if (!paymentIds.length) return new Map();
  const rows = await deps.sql<
    { id: string; paymentId: string }[]
  >`select distinct on (x.id) i.id, x.id as payment_id from marketplace_invoices i
    join course_offer_payments x on x.id = coalesce(i.offer_payment_id, i.corrected_payment_id) join course_offer_purchases p on p.id = x.purchase_id
    where x.id in ${deps.sql(paymentIds)} and p.user_id is not null
    order by x.id, (i.corrected_payment_id is not null) desc, i.issued_at desc, i.number desc`;
  return new Map(rows.map((r) => [r.paymentId, signedInvoiceUrl(deps, r.id)]));
}

/** Whether an invoice link is signed and not expired: with the invoice key, or the old one during the overlap (ADR 0619). */
export function invoiceSigned(deps: Deps, id: string, exp: number, sig: string): boolean {
  const given = Buffer.from(sig);
  // The invoice key, and the old one while the switch's overlap lasts (ADR 0619).
  const signed = deps.config.keys.invoice.accepted().some((key) => {
    const expected = Buffer.from(invoiceSig(key, id, exp));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
  return exp >= Date.now() / 1000 && signed;
}

/** A buyer's invoice as PDF: from the seller (the organisation as agency, the platform as reseller) to the buyer. */
/**
 * A day of an offer's paid period on the buyer's invoice, in the zone the invoice keeps (ADR 0535 addendum Z6): the
 * organisation's when it issues the invoice in its own name (F1). Invoices from before (`UTC`) print as they did, in
 * the session's zone.
 */
export const periodDaySql = (sql: Sql, column: string) =>
  sql`to_char(case when i.time_zone = 'UTC' then ${sql(column)} else ${sql(column)} at time zone i.time_zone end, 'YYYY-MM-DD')`;

/** Renders the numbered sale, credit or correction with its original invoice reference. */
export async function saleInvoicePdf(deps: Deps, id: string): Promise<{ number: string; bytes: Uint8Array } | null> {
  const { sql } = deps;
  const [inv] = await sql<
    {
      tenantId: string;
      seller: "organisation" | "platform";
      number: string;
      buyerName: string | null;
      buyerEmail: string | null;
      buyerAddress: string | null;
      buyerVatId: string | null;
      grossCents: number;
      taxCents: number;
      rateBps: number;
      currency: string;
      note: string | null;
      issuedAt: Date;
      timeZone: string;
      item: string;
      locale: Locale | null;
      vatNote: string | null;
      correctsNumber: string | null;
      correctsDay: string | null;
    }[]
  >`
    select i.tenant_id, i.seller, i.number, i.buyer_name, i.buyer_email, i.buyer_address, i.buyer_vat_id, i.gross_cents, i.tax_cents, i.rate_bps, i.currency, i.note, i.issued_at, i.time_zone,
      coalesce(c.title, o.course_title, l.title, p.title, offer.snapshot->>'title' || coalesce(' (' || ${periodDaySql(sql, "x.period_start")} || ' – ' || ${periodDaySql(sql, "x.period_end")} || ')', ''), '') as item,
      u.locale, s.vat_note, i.corrects_number, i.corrects_day
    from marketplace_invoices i left join orders o on o.id = i.order_id
      left join course_offer_payments x on x.id = coalesce(i.offer_payment_id, i.corrected_payment_id) left join course_offer_purchases op on op.id = x.purchase_id left join course_offers offer on offer.id = op.offer_id
      left join users u on u.id = coalesce(o.user_id, op.user_id)
      left join courses c on c.id = o.course_id left join live_sessions l on l.id = o.live_session_id left join mentoring_packages p on p.id = o.mentoring_package_id
      left join marketplace_sellers s on s.tenant_id = i.tenant_id
    where i.id = ${id}`;
  if (!inv) return null;
  const from = inv.seller === "organisation" ? await organisationParty(sql, inv.tenantId) : await platformParty(deps);
  const to: InvoiceParty = {
    name: inv.buyerName ?? inv.buyerEmail ?? "",
    lines: (inv.buyerAddress ?? "").split("\n").filter(Boolean),
    vatNumber: inv.buyerVatId,
  };
  const bytes = await invoicePdf({
    locale: inv.locale,
    commission: false,
    ...(inv.correctsNumber && inv.correctsDay
      ? inv.grossCents < 0
        ? { credits: [{ number: inv.correctsNumber, day: inv.correctsDay }] }
        : { corrects: { number: inv.correctsNumber, day: inv.correctsDay } }
      : {}),
    number: inv.number,
    issuedAt: inv.issuedAt,
    timeZone: inv.timeZone,
    from,
    to,
    item: inv.item,
    grossCents: inv.grossCents,
    taxCents: inv.taxCents,
    rateBps: inv.rateBps,
    currency: inv.currency,
    notes: [inv.note ?? "", inv.seller === "organisation" ? (inv.vatNote ?? "") : ""],
  });
  return { number: inv.number, bytes };
}
