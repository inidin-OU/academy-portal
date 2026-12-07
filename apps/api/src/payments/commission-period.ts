import type postgres from "postgres";
import type { CommissionInvoiceView } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { addDaysLocal, localDay, type Day } from "../time/calendar.js";
import { now } from "../time/clock.js";
import { addMonthKeys, companyMonth, type MonthKey } from "../time/company.js";
import { bucketSql } from "../time/sql.js";
import { zoneOf } from "../time/zones.js";

type Fragment = postgres.PendingQuery<postgres.Row[]>;

/**
 * The months of the platform's commission invoices to organisations selling as agency (ADR 0205; ADR 0535, stage 3,
 * addendum Z5). A month is the company's month (UTC). Each invoice stores the period it sums, and the
 * periods follow on from each other without a gap: an open month starts where the invoice of the month before ends and
 * ends where the invoice of the month after starts. So the invoices from before Z5, summed in the platform zone,
 * and the first ones in the company's zone sum every sale exactly once. The admin console issues the same invoices
 * with a copy of these rules (its marketplace-money.ts).
 */

/**
 * How long after its end a month can be invoiced: not at all, a month ends at its end (24:00 in UTC on its last
 * day; the user's decision F2 of 03.12.2026, ADR 0535 Z5). A payment whose notice comes after the month's invoice was
 * issued gets a corrective invoice for that month (ADR 0552, commission-invoices.ts).
 */
export const COMMISSION_GRACE_DAYS = 0;

/** The instant from which a month's commission invoice can be issued. */
export function commissionIssuableFrom(month: MonthKey): Date {
  return addDaysLocal(zoneOf("company"), companyMonth(month).next, COMMISSION_GRACE_DAYS);
}

/** The company's day from which a month's commission invoice can be issued, "YYYY-MM-DD". */
export const commissionIssuableDay = (month: MonthKey): Day =>
  localDay(zoneOf("company"), commissionIssuableFrom(month));

/** Whether a month's commission invoice can be issued at `at` (now by default). */
export const commissionIssuable = (month: MonthKey, at: Date = now()): boolean =>
  at.getTime() >= commissionIssuableFrom(month).getTime();

/** The period an invoice sums: [start, next). */
export interface CommissionPeriod {
  start: Date;
  next: Date;
}

/** A period in SQL: its bounds as instants or as columns (an invoice's `period_start`, `period_end`). */
interface PeriodSql {
  start: Date | Fragment;
  next: Date | Fragment;
}

/** The periods of an organisation's commission invoices issued so far, by month (a correction has its month's). */
export async function issuedPeriods(sql: Sql | Tx, tenantId: string): Promise<Map<MonthKey, CommissionPeriod>> {
  const rows = await sql<{ month: string; periodStart: Date; periodEnd: Date }[]>`
    select to_char(month, 'YYYY-MM') as month, period_start, period_end
    from marketplace_commission_invoices where tenant_id = ${tenantId} and corrects_id is null`;
  return new Map(rows.map((r) => [r.month, { start: r.periodStart, next: r.periodEnd }]));
}

/**
 * The period an open month sums: the company's month, but from the end of the invoice of the month before and up to
 * the start of the invoice of the month after where those are issued.
 */
export function openPeriod(month: MonthKey, issued: Map<MonthKey, CommissionPeriod>): CommissionPeriod {
  const own = companyMonth(month);
  const before = issued.get(addMonthKeys(month, -1));
  const after = issued.get(addMonthKeys(month, 1));
  return { start: before?.next ?? own.start, next: after?.start ?? own.next };
}

/**
 * SQL: the entries an invoice of the period would hold, from `marketplace_entries e join orders o`: the
 * organisation's sales as agency with a commission, booked in the period and on no invoice yet. Writing an invoice
 * puts exactly these on it: the database's trigger put_entries_on_commission_invoice (migration 0546, ADR 0552) is
 * the rule, for the portal and the admin console alike; this is its preview and must say the same.
 */
export const commissionEntriesSql = (sql: Sql | Tx, tenantId: string | Fragment, period: PeriodSql): Fragment =>
  sql`e.tenant_id = ${tenantId} and o.sale_model = 'agency' and e.commission_cents <> 0 and e.commission_invoice_id is null
    and e.occurred_at >= ${period.start} and e.occurred_at < ${period.next}`;

/** The platform setting from when a late booking gets its corrective invoice: the rollout (ADR 0552, F3 decided). */
export const CORRECTIONS_FROM_KEY = "commissionCorrectionsFrom";

/**
 * SQL: the late bookings a corrective invoice of an issued month would hold (`marketplace_entries e join orders o`):
 * those of its period on no invoice yet, booked since the setting's moment (the rollout; none set: every one). The
 * trigger puts the same ones on a corrective invoice.
 */
export const lateEntriesSql = (sql: Sql | Tx, tenantId: string | Fragment, period: PeriodSql): Fragment =>
  sql`${commissionEntriesSql(sql, tenantId, period)} and e.created_at >= coalesce(
    (select case when jsonb_typeof(value) = 'string' then (value #>> '{}')::timestamptz end
     from platform_settings where key = ${CORRECTIONS_FROM_KEY}), '-infinity'::timestamptz)`;

/**
 * From when a month that comes to less than nothing gets a credit note (ADR 0552 addendum, QF3): months that end after
 * the rollout, the moment of commissionCorrectionsFrom; none set, every month. Older ones are the accounting's, by hand.
 */
export async function creditsFrom(sql: Sql | Tx): Promise<Date | null> {
  const [row] = await sql<{ at: Date | null }[]>`
    select case when jsonb_typeof(value) = 'string' then (value #>> '{}')::timestamptz end as at
    from platform_settings where key = ${CORRECTIONS_FROM_KEY}`;
  return row?.at ?? null;
}

/** Whether a month gets a credit note when it comes to less than nothing. */
export const creditable = (month: MonthKey, from: Date | null): boolean =>
  from === null || companyMonth(month).next.getTime() > from.getTime();

/** The commission and its currency of a period. */
export async function commissionIn(
  sql: Sql | Tx,
  tenantId: string,
  period: CommissionPeriod,
): Promise<{ commission: number; currency: string | null; entries: number }> {
  const [sum] = await sql<{ commission: number; currency: string | null; entries: number }[]>`
    select coalesce(sum(e.commission_cents), 0)::int as commission, min(e.currency) as currency, count(*)::int as entries
    from marketplace_entries e join orders o on o.id = e.order_id
    where ${commissionEntriesSql(sql, tenantId, period)}`;
  return sum ?? { commission: 0, currency: null, entries: 0 };
}

/**
 * The months not yet invoiced that hold commission, newest first: the company's months of the organisation's sales as
 * agency, and next to a month already invoiced the month an entry outside its period belongs to. A month that comes
 * to exactly nothing is done without a document; one below nothing gets a credit note where it is creditable.
 */
export async function openMonths(
  sql: Sql | Tx,
  tenantId: string,
  issued: Map<MonthKey, CommissionPeriod>,
): Promise<{ month: MonthKey; period: CommissionPeriod; commission: number; currency: string | null }[]> {
  const buckets = await sql<{ month: string }[]>`
    select distinct to_char(${bucketSql(sql, "month", "e.occurred_at", zoneOf("company"))}, 'YYYY-MM') as month
    from marketplace_entries e join orders o on o.id = e.order_id
    where e.tenant_id = ${tenantId} and o.sale_model = 'agency' and e.commission_cents <> 0
      and e.commission_invoice_id is null
    order by 1 desc`;
  const candidates = new Set<MonthKey>();
  for (const { month } of buckets) {
    if (!issued.has(month)) candidates.add(month);
    else
      for (const near of [addMonthKeys(month, -1), addMonthKeys(month, 1)]) if (!issued.has(near)) candidates.add(near);
  }
  const out = [];
  const from = await creditsFrom(sql);
  for (const month of [...candidates].sort().reverse()) {
    const period = openPeriod(month, issued);
    if (period.start.getTime() >= period.next.getTime()) continue;
    const sum = await commissionIn(sql, tenantId, period);
    if (sum.commission > 0 || (sum.commission < 0 && creditable(month, from)))
      out.push({ month, period, commission: sum.commission, currency: sum.currency });
  }
  return out;
}

/** The late bookings of the organisation's issued months not yet on a corrective invoice, per month. */
export async function pendingCorrections(
  sql: Sql | Tx,
  tenantId: string,
): Promise<{ month: MonthKey; corrects: string; commission: number; currency: string | null }[]> {
  return sql<{ month: string; corrects: string; commission: number; currency: string | null }[]>`
    select to_char(i.month, 'YYYY-MM') as month, i.number as corrects, s.commission, s.currency
    from marketplace_commission_invoices i
    cross join lateral (
      select coalesce(sum(e.commission_cents), 0)::int as commission, min(e.currency) as currency, count(*)::int as entries
      from marketplace_entries e join orders o on o.id = e.order_id
      where ${lateEntriesSql(sql, tenantId, { start: sql`i.period_start`, next: sql`i.period_end` })}
    ) s
    where i.tenant_id = ${tenantId} and i.corrects_id is null and s.entries > 0 and s.commission <> 0
    order by i.month desc`;
}

/**
 * The organisation's commission invoices for sales as agency (ADR 0205): those issued, corrective ones (ADR 0552)
 * beside the month's own; the months not invoiced yet with what they come to so far and from when their invoice can
 * be issued; and late bookings of an issued month waiting for their corrective invoice (the next run issues it).
 */
export async function commissionMonths(sql: Sql, tenantId: string): Promise<CommissionInvoiceView[]> {
  const issued = await sql<
    {
      month: string;
      number: string;
      corrects: string | null;
      grossCents: number;
      taxCents: number;
      currency: string;
    }[]
  >`
    select to_char(i.month, 'YYYY-MM') as month, i.number, c.number as corrects, i.gross_cents, i.tax_cents, i.currency
    from marketplace_commission_invoices i left join marketplace_commission_invoices c on c.id = i.corrects_id
    where i.tenant_id = ${tenantId} order by i.month desc, i.issued_at desc limit 72`;
  const open = await openMonths(sql, tenantId, await issuedPeriods(sql, tenantId));
  const late = await pendingCorrections(sql, tenantId);
  const views: CommissionInvoiceView[] = [
    ...issued.map((i) => ({ ...i, issuable: false, issuableFrom: null })),
    ...late.map((l) => ({
      month: l.month,
      number: null,
      corrects: l.corrects,
      grossCents: l.commission,
      taxCents: 0,
      currency: l.currency ?? "eur",
      issuable: false,
      issuableFrom: null,
    })),
    ...open.map((m) => ({
      month: m.month,
      number: null,
      corrects: null,
      grossCents: m.commission,
      taxCents: 0,
      currency: m.currency ?? "eur",
      issuable: commissionIssuable(m.month),
      issuableFrom: commissionIssuableDay(m.month),
    })),
  ];
  // Newest month first; in a month its own invoice, then its corrections in the order they were issued.
  const rank = (v: CommissionInvoiceView) => (v.corrects === null ? "0" : v.number === null ? "2" : `1${v.number}`);
  return views.sort((a, b) => b.month.localeCompare(a.month) || rank(a).localeCompare(rank(b))).slice(0, 72);
}
