import type { Locale } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { documentDay, issueStamp, isMonthKey, type MonthKey } from "../time/company.js";
import {
  commissionEntriesSql,
  commissionIn,
  commissionIssuable,
  creditable,
  creditsFrom,
  issuedPeriods,
  lateEntriesSql,
  openMonths,
  openPeriod,
  type CommissionPeriod,
} from "./commission-period.js";
import { nextNumber } from "./invoice-numbers.js";
import { invoicePdf, organisationParty, platformParty, rateFor, taxIn, type Deps } from "./marketplace-invoices.js";

/**
 * The platform's commission invoices to organisations selling as agency (ADR 0205; ADR 0535 Z5; ADR 0552): one per
 * finished month of the company (UTC), and a corrective invoice for that month when a sale's payment notice
 * arrives after the month's invoice was issued (its time of payment lies in the month). Each invoice holds the entries
 * the database's trigger puts on it when it is written (migration 0546) and takes its amount from exactly those. One
 * organisation's invoices are written one at a time (the admin console takes the same lock), so no entry is on two,
 * and a number is drawn only for an invoice that is written (a rollback gives it back). The admin console has a copy
 * (its marketplace-commission.ts, keep them equal).
 */

/** Rolls an invoice's transaction back: nothing to invoice, its number given back. */
class NothingToInvoice extends Error {}

const lockOrganisation = (tx: Tx, tenantId: string) =>
  tx`select pg_advisory_xact_lock(hashtext(${`commission-invoice:${tenantId}`}))`;

/** The month's own invoice (not a correction) of an organisation. */
const monthInvoice = async (sql: Sql | Tx, tenantId: string, month: MonthKey) =>
  (
    await sql<{ id: string }[]>`select id from marketplace_commission_invoices
      where tenant_id = ${tenantId} and month = ${`${month}-01`}::date and corrects_id is null`
  )[0] ?? null;

type Rate = { rateBps: number; note: string | null };
/** An entry of a credit note's month, with the rate and the invoice of the sale it refunds (none for a sale). */
type CreditEntry = { id: string; commission: number; rateBps: number; note: string | null; originalId: string | null };
type InvoiceOf = { tenantId: string; month: MonthKey; period: CommissionPeriod; rate: Rate; correctsId: string | null };

/** Draws an invoice's number and inserts it; the trigger puts the period's entries on no invoice yet on it. */
async function insertInvoice(tx: Tx, invoice: InvoiceOf): Promise<{ id: string }> {
  // zone: company – the invoice's date and the year of its number from one instant in the company's zone
  const stamp = issueStamp();
  const number = await nextNumber(tx, "platform-commission", "COM", stamp.year);
  const { tenantId, month, period, rate, correctsId } = invoice;
  const [row] = await tx<{ id: string }[]>`
    insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, note, issued_at, time_zone, period_start, period_end, corrects_id)
    values (${tenantId}, ${`${month}-01`}::date, ${number}, 0, 0, ${rate.rateBps}, 'eur', ${rate.note},
            ${stamp.at}, ${stamp.zone}, ${period.start}, ${period.next}, ${correctsId})
    returning id`;
  return row!;
}

/** Takes an invoice's amount, tax and currency from the entries on it; NothingToInvoice where `keep` refuses it. */
async function settle(tx: Tx, id: string, rateBps: number, keep: (commission: number) => boolean): Promise<void> {
  const [sum] = await tx<{ commission: number; currency: string | null }[]>`
    select coalesce(sum(commission_cents), 0)::int as commission, min(currency) as currency
    from marketplace_entries where commission_invoice_id = ${id}`;
  if (!keep(sum!.commission)) throw new NothingToInvoice();
  await tx`update marketplace_commission_invoices set gross_cents = ${sum!.commission},
    tax_cents = ${taxIn(sum!.commission, rateBps)}, currency = ${sum!.currency ?? "eur"} where id = ${id}`;
}

/**
 * Writes an invoice of a period: draws its number, inserts it (the trigger puts the entries on it), and takes its
 * amount, tax and currency from those entries. Throws NothingToInvoice where `keep` refuses the amount.
 */
async function writeInvoice(
  tx: Tx,
  invoice: InvoiceOf,
  keep: (commission: number) => boolean,
): Promise<{ id: string }> {
  const row = await insertInvoice(tx, invoice);
  await settle(tx, row.id, invoice.rate.rateBps, keep);
  return row;
}

/**
 * The credit note(s) of a month that comes to less than nothing (ADR 0552 addendum, 03.12.2026): from the same series,
 * dated in UTC, naming the invoices they correct. A refund's tax is at the rate of the invoice its sale was on (the
 * tax arose there); an entry without one at the organisation's rate now. One document per rate: the first takes the
 * period's entries (the trigger), the others are moved over; a rate whose entries come to nothing gets none.
 */
async function writeCredits(
  tx: Tx,
  invoice: Omit<InvoiceOf, "rate" | "correctsId">,
  orgRate: Rate,
): Promise<{ id: string }> {
  const rows = await tx<CreditEntry[]>`
    select e.id, e.commission_cents as commission, coalesce(oi.rate_bps, ${orgRate.rateBps}) as rate_bps,
      case when oi.id is null then ${orgRate.note} else oi.note end as note, oi.id as original_id
    from marketplace_entries e join orders o on o.id = e.order_id
    left join lateral (
      select i.id, i.rate_bps, i.note from marketplace_entries s join marketplace_commission_invoices i on i.id = s.commission_invoice_id
      where s.order_id = e.order_id and s.kind = 'sale' order by i.issued_at limit 1
    ) oi on e.kind <> 'sale'
    where ${commissionEntriesSql(tx, invoice.tenantId, invoice.period)} order by e.id`;
  const groups = new Map<number, CreditEntry[]>();
  for (const r of rows) groups.set(r.rateBps, [...(groups.get(r.rateBps) ?? []), r]);
  const byRate = [...groups.entries()].sort(([a], [b]) => a - b).filter(([, g]) => g.some((r) => r.commission !== 0));
  if (!byRate.length) throw new NothingToInvoice();
  let head: { id: string } | null = null;
  for (const [rateBps, group] of byRate) {
    if (group.reduce((n, r) => n + r.commission, 0) === 0) continue;
    const rate = { rateBps, note: group[0]?.note ?? null };
    const row = await insertInvoice(tx, { ...invoice, rate, correctsId: null });
    head ??= row;
    if (row.id !== head.id)
      await tx`update marketplace_entries set commission_invoice_id = ${row.id} where id = any(${group.map((r) => r.id)}::uuid[])`;
    const originals = [...new Set(group.map((r) => r.originalId).filter((x): x is string => x !== null))];
    if (originals.length)
      await tx`insert into marketplace_commission_credit_refs (credit_id, invoice_id)
        select ${row.id}, unnest(${originals}::uuid[]) on conflict do nothing`;
  }
  if (!head) throw new NothingToInvoice();
  // Each document's amount from its entries, now that they are where their rate puts them.
  for (const [rateBps] of byRate) {
    const [own] = await tx<{ id: string }[]>`select id from marketplace_commission_invoices
      where tenant_id = ${invoice.tenantId} and month = ${`${invoice.month}-01`}::date and rate_bps = ${rateBps} and corrects_id is null`;
    if (own) await settle(tx, own.id, rateBps, () => true);
  }
  return head;
}

/** Runs `write` in a transaction under the organisation's lock; NothingToInvoice rolls it back and gives null. */
async function underLock(
  sql: Sql,
  tenantId: string,
  write: (tx: Tx) => Promise<{ id: string } | null>,
): Promise<{ id: string } | null> {
  try {
    return (await sql.begin(async (tx) => {
      await lockOrganisation(tx, tenantId);
      return write(tx);
    })) as { id: string } | null;
  } catch (err) {
    if (err instanceof NothingToInvoice) return null;
    throw err;
  }
}

/**
 * Issues (once) the commission invoice of a finished month: the commission is gross, its tax by the host's rate for
 * the organisation's country. It sums the month's period (commission-period.ts) and stores it. None where the
 * month's entries come to nothing.
 */
export async function issueCommissionInvoice(
  sql: Sql,
  tenantId: string,
  month: string,
): Promise<{ id: string } | null> {
  if (!isMonthKey(month) || !commissionIssuable(month)) return null;
  const already = await monthInvoice(sql, tenantId, month);
  if (already) return already;
  const country = await withTenant(
    sql,
    { tenantId },
    async (tx) =>
      (await tx<{ country: string | null }[]>`select country from marketplace_sellers where tenant_id = ${tenantId}`)[0]
        ?.country ?? null,
  );
  const rate = await rateFor(sql, country, "commission");
  return underLock(sql, tenantId, async (tx) => {
    const again = await monthInvoice(tx, tenantId, month);
    if (again) return again;
    const period = openPeriod(month, await issuedPeriods(tx, tenantId));
    if (period.start.getTime() >= period.next.getTime()) return null;
    // Below nothing a credit note, where the month is creditable; exactly nothing, no document at all.
    const { commission } = await commissionIn(tx, tenantId, period);
    if (commission < 0)
      return creditable(month, await creditsFrom(tx)) ? writeCredits(tx, { tenantId, month, period }, rate) : null;
    return writeInvoice(tx, { tenantId, month, period, rate, correctsId: null }, (c) => c > 0);
  });
}

/**
 * Issues the corrective invoice of an issued month for its late bookings (ADR 0552): sales of the month's period on
 * no invoice yet, booked since the platform's setting (lateEntriesSql). It has a number of its own from the same
 * series, its date in UTC, the month and period of the invoice it corrects, and that invoice's rate and note: the
 * tax arose in that month. None where there are no late bookings, or where they come to nothing.
 */
export async function issueCommissionCorrection(
  sql: Sql,
  tenantId: string,
  month: string,
): Promise<{ id: string } | null> {
  if (!isMonthKey(month)) return null;
  return underLock(sql, tenantId, async (tx) => {
    const [original] = await tx<
      { id: string; rateBps: number; note: string | null; periodStart: Date; periodEnd: Date }[]
    >`select id, rate_bps, note, period_start, period_end from marketplace_commission_invoices
      where tenant_id = ${tenantId} and month = ${`${month}-01`}::date and corrects_id is null`;
    if (!original) return null;
    const period = { start: original.periodStart, next: original.periodEnd };
    const [late] = await tx<{ entries: number }[]>`
      select count(*)::int as entries from marketplace_entries e join orders o on o.id = e.order_id
      where ${lateEntriesSql(tx, tenantId, period)}`;
    if (!late?.entries) return null;
    const rate = { rateBps: original.rateBps, note: original.note };
    return writeInvoice(tx, { tenantId, month, period, rate, correctsId: original.id }, (c) => c !== 0);
  });
}

/**
 * The run (jobs/billing.ts, every six hours): a corrective invoice for every issued month with late bookings, one per
 * organisation and month, so several late notices of a month share one. An organisation that fails is logged and
 * the others go on; several API processes running it at once issue each correction once (the lock).
 */
export async function issueCommissionCorrections(
  sql: Sql,
  log: { error(obj: unknown, msg?: string): void },
): Promise<string[]> {
  const due = await sql<{ tenantId: string; month: string }[]>`
    select i.tenant_id, to_char(i.month, 'YYYY-MM') as month from marketplace_commission_invoices i
    where i.corrects_id is null and exists (
      select 1 from marketplace_entries e join orders o on o.id = e.order_id
      where ${lateEntriesSql(sql, sql`i.tenant_id`, { start: sql`i.period_start`, next: sql`i.period_end` })})
    order by i.month, i.tenant_id`;
  const issued: string[] = [];
  for (const { tenantId, month } of due) {
    try {
      const row = await issueCommissionCorrection(sql, tenantId, month);
      if (row) issued.push(row.id);
    } catch (err) {
      log.error({ err, tenantId, month }, "issuing a corrective commission invoice failed");
    }
  }
  return issued;
}

/**
 * The month's own invoices of the run (ADR 0552, F5): every finished month of an organisation with commission not yet
 * invoiced gets its invoice without anyone asking for it, from 00:00 on the 1st of the next month in UTC. An
 * organisation that fails is logged and the others go on.
 */
export async function issueFinishedMonths(
  sql: Sql,
  log: { error(obj: unknown, msg?: string): void },
): Promise<string[]> {
  const sellers = await sql<{ tenantId: string }[]>`
    select distinct e.tenant_id from marketplace_entries e join orders o on o.id = e.order_id
    where o.sale_model = 'agency' and e.commission_cents <> 0 and e.commission_invoice_id is null`;
  const issued: string[] = [];
  for (const { tenantId } of sellers) {
    try {
      const months = await openMonths(sql, tenantId, await issuedPeriods(sql, tenantId));
      for (const { month } of months.filter((m) => commissionIssuable(m.month)).reverse()) {
        const row = await issueCommissionInvoice(sql, tenantId, month);
        if (row) issued.push(row.id);
      }
    } catch (err) {
      log.error({ err, tenantId }, "issuing a month's commission invoice failed");
    }
  }
  return issued;
}

/**
 * A commission invoice as PDF. Without a number the month's own, issued on first request; with one, that invoice of
 * the month already issued (the month's own or a correction), never issuing one.
 */
export async function commissionInvoicePdf(
  deps: Deps,
  tenantId: string,
  month: string,
  locale: Locale | null,
  number?: string,
): Promise<{ number: string; bytes: Uint8Array } | null> {
  const { sql } = deps;
  if (!isMonthKey(month)) return null;
  const id = number
    ? ((
        await sql<{ id: string }[]>`select id from marketplace_commission_invoices
          where tenant_id = ${tenantId} and month = ${`${month}-01`}::date and number = ${number}`
      )[0] ?? null)
    : await issueCommissionInvoice(sql, tenantId, month);
  if (!id) return null;
  const [inv] = await sql<
    {
      number: string;
      grossCents: number;
      taxCents: number;
      rateBps: number;
      currency: string;
      note: string | null;
      issuedAt: Date;
      timeZone: string;
      correctsNumber: string | null;
      correctsIssuedAt: Date | null;
      correctsTimeZone: string | null;
    }[]
  >`
    select i.number, i.gross_cents, i.tax_cents, i.rate_bps, i.currency, i.note, i.issued_at, i.time_zone,
      c.number as corrects_number, c.issued_at as corrects_issued_at, c.time_zone as corrects_time_zone
    from marketplace_commission_invoices i left join marketplace_commission_invoices c on c.id = i.corrects_id
    where i.id = ${id.id}`;
  if (!inv) return null;
  const de = locale === "de";
  // A month's own document below nothing is a credit note: the invoices it corrects, as stored with it.
  const credits =
    inv.grossCents < 0 && !inv.correctsNumber
      ? (
          await sql<{ number: string; issuedAt: Date; timeZone: string }[]>`
            select i.number, i.issued_at, i.time_zone from marketplace_commission_credit_refs r
            join marketplace_commission_invoices i on i.id = r.invoice_id where r.credit_id = ${id.id} order by i.issued_at, i.number`
        ).map((c) => ({ number: c.number, day: documentDay(c.timeZone, c.issuedAt) }))
      : null;
  const corrects =
    inv.correctsNumber && inv.correctsIssuedAt && inv.correctsTimeZone
      ? { number: inv.correctsNumber, day: documentDay(inv.correctsTimeZone, inv.correctsIssuedAt) }
      : null;
  const bytes = await invoicePdf({
    locale,
    commission: true,
    corrects,
    credits,
    number: inv.number,
    issuedAt: inv.issuedAt,
    timeZone: inv.timeZone,
    from: await platformParty(deps),
    to: await organisationParty(sql, tenantId),
    item: credits
      ? de
        ? `Gutschrift Provision ${month}, erstattete Verkäufe`
        : `Credit note on commission ${month}, refunded sales`
      : corrects
        ? de
          ? `Provision ${month}, nachträglich gebuchte Verkäufe`
          : `Commission ${month}, sales booked later`
        : de
          ? `Provision ${month}`
          : `Commission ${month}`,
    grossCents: inv.grossCents,
    taxCents: inv.taxCents,
    rateBps: inv.rateBps,
    currency: inv.currency,
    notes: [
      inv.note ?? "",
      ...(corrects
        ? de
          ? [
              `Leistungszeitraum: Monat ${month}, wie Rechnung ${corrects.number}.`,
              "Ergänzt sie um Verkäufe, deren Zahlung erst nach ihrer Ausstellung gemeldet wurde.",
            ]
          : [
              `Period of supply: the month ${month}, as invoice ${corrects.number}.`,
              "Adds the sales whose payment was reported only after that invoice was issued.",
            ]
        : []),
      de
        ? "Mit den Verkäufen des Monats verrechnet; nichts zu zahlen."
        : "Set off against the sales of the month; nothing to pay.",
    ],
  });
  return { number: inv.number, bytes };
}
