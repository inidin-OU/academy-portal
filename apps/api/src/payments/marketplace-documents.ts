/**
 * The statement for one payout of a run (ADR 0205); the run's SEPA file and CSV are made in
 * the admin console (ADR 0264). No country's rule is built in: the statement says what was sold, what the platform
 * kept and what is paid out,
 * with the organisation's own words on its VAT status; with self-billing it says it is one.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Locale } from "@academy/contracts";
import { localDay } from "../time/calendar.js";
import { documentDay } from "../time/company.js";
import type { SellerRow } from "./marketplace-sellers.js";

const require = createRequire(import.meta.url);
const FONTS = {
  regular: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf")),
  bold: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")),
};

/** One line of a statement: a sale, refund, dispute or adjustment with its amounts. */
export interface StatementLine {
  date: Date;
  kind: string;
  item: string | null;
  grossCents: number;
  taxCents: number;
  commissionCents: number;
  shareCents: number;
}

/** The seller data a statement shows. */
type StatementSeller = Pick<
  SellerRow,
  | "legalName"
  | "addressLine1"
  | "addressLine2"
  | "postalCode"
  | "city"
  | "country"
  | "vatNumber"
  | "vatNote"
  | "ibanHint"
>;

const L: Record<"en" | "de", Record<string, string>> = {
  en: {
    statement: "Statement",
    selfBilling: "Self-billing statement",
    number: "Number",
    date: "Date",
    run: "Payout run",
    from: "From",
    to: "To",
    gross: "Gross",
    tax: "Tax",
    commission: "Commission",
    share: "Share",
    total: "Paid out",
    vat: "VAT status",
    iban: "Paid to",
    selfBillingNote: "Issued by the platform on behalf of the seller under the self-billing agreement.",
    opening: "Opening balance",
    sale: "Sale",
    refund: "Refund",
    dispute: "Dispute",
    dispute_won: "Dispute won",
    adjustment: "Adjustment",
    payout: "Payout",
  },
  de: {
    statement: "Abrechnung",
    selfBilling: "Gutschrift (Self-Billing)",
    number: "Nummer",
    date: "Datum",
    run: "Auszahlungslauf",
    from: "Von",
    to: "An",
    gross: "Brutto",
    tax: "Steuer",
    commission: "Provision",
    share: "Anteil",
    total: "Ausgezahlt",
    vat: "Umsatzsteuerstatus",
    iban: "Ausgezahlt auf",
    selfBillingNote: "Von der Plattform im Namen des Verkäufers ausgestellt, nach der Vereinbarung über Self-Billing.",
    opening: "Anfangsguthaben",
    sale: "Verkauf",
    refund: "Erstattung",
    dispute: "Streitfall",
    dispute_won: "Streitfall gewonnen",
    adjustment: "Korrektur",
    payout: "Auszahlung",
  },
};

/** The seller the statement is made out to, a line each: name (or the organisation's), address, country, VAT number. */
function recipientLines(s: StatementSeller | null, organisation: string): string[] {
  return [
    s?.legalName ?? organisation,
    s?.addressLine1,
    s?.addressLine2,
    [s?.postalCode, s?.city].filter(Boolean).join(" "),
    s?.country,
    s?.vatNumber,
  ].filter((v): v is string => !!v);
}

/** A statement line's label: its day in the run's zone, its kind and item, cut to fit the column. */
function lineLabel(t: Record<string, string>, timeZone: string, l: StatementLine): string {
  const label = `${localDay(timeZone, l.date)}  ${t[l.kind] ?? l.kind}${l.item ? `: ${l.item}` : ""}`;
  return label.length > 52 ? `${label.slice(0, 51)}…` : label;
}

/** The statement of one payout as a PDF; its date and its lines' dates are days in the run's zone (`timeZone`). */
export async function statementPdf(input: {
  locale: Locale | null;
  selfBilling: boolean;
  number: string;
  runNumber: number;
  issuedAt: Date;
  timeZone: string;
  platform: string;
  seller: StatementSeller | null;
  organisation: string;
  currency: string;
  lines: StatementLine[];
  paidCents: number;
}): Promise<Uint8Array> {
  const t = L[input.locale === "de" ? "de" : "en"];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(FONTS.regular, { subset: true });
  const bold = await doc.embedFont(FONTS.bold, { subset: true });
  const money = (c: number) =>
    new Intl.NumberFormat(input.locale ?? "en", { style: "currency", currency: input.currency.toUpperCase() }).format(
      c / 100,
    );
  let page: PDFPage = doc.addPage([595, 842]);
  let y = 800;
  const text = (s: string, x: number, f: PDFFont = regular, size = 10) =>
    page.drawText(s, { x, y, size, font: f, color: rgb(0.06, 0.09, 0.16) });
  const right = (s: string, xRight: number, f: PDFFont = regular, size = 10) =>
    page.drawText(s, { x: xRight - f.widthOfTextAtSize(s, size), y, size, font: f });
  const line = (dy = 14) => {
    y -= dy;
    if (y < 60) {
      page = doc.addPage([595, 842]);
      y = 800;
    }
  };

  text(input.selfBilling ? t.selfBilling! : t.statement!, 50, bold, 16);
  line(24);
  text(`${t.number}: ${input.number}`, 50);
  text(`${t.date}: ${documentDay(input.timeZone, input.issuedAt)}`, 300);
  line();
  text(`${t.run}: ${input.runNumber}`, 50);
  line(22);
  text(t.from!, 50, bold);
  text(t.to!, 300, bold);
  line();
  const s = input.seller;
  const to = recipientLines(s, input.organisation);
  const from = [input.platform];
  for (let i = 0; i < Math.max(to.length, from.length); i++) {
    if (from[i]) text(from[i]!, 50);
    if (to[i]) text(to[i]!, 300);
    line();
  }
  line(10);
  const cols = { gross: 330, tax: 395, commission: 470, share: 545 };
  text(t.date!, 50, bold, 9);
  right(t.gross!, cols.gross, bold, 9);
  right(t.tax!, cols.tax, bold, 9);
  right(t.commission!, cols.commission, bold, 9);
  right(t.share!, cols.share, bold, 9);
  line();
  for (const l of input.lines) {
    text(lineLabel(t, input.timeZone, l), 50, regular, 9);
    right(money(l.grossCents), cols.gross, regular, 9);
    right(money(l.taxCents), cols.tax, regular, 9);
    right(money(l.commissionCents), cols.commission, regular, 9);
    right(money(l.shareCents), cols.share, regular, 9);
    line(13);
  }
  line(6);
  text(t.total!, 50, bold, 11);
  right(money(input.paidCents), cols.share, bold, 11);
  line(22);
  if (s?.ibanHint) {
    text(`${t.iban}: IBAN ${s.ibanHint}`, 50, regular, 9);
    line();
  }
  if (s?.vatNote) {
    text(`${t.vat}: ${s.vatNote.slice(0, 120)}`, 50, regular, 9);
    line();
  }
  if (input.selfBilling) {
    text(t.selfBillingNote!, 50, regular, 8);
    line();
  }
  return doc.save();
}

/** One cell of a CSV line, safe for spreadsheets. */
export const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",;\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
