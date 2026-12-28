/**
 * The platform's retention (ADR 0324) of accounting records: seven years after the end of their financial year
 * (applicable accounting requirements), and an erased organisation's plan, add-on and order rows ten years; what the sweep
 * deletes and what is due next.
 */
import type { Sql } from "../db/client.js";
import { deleteInBatches, ZONE, type Db, type Forecast, type Fragment } from "./platform-plan.js";

/**
 * The first moment of the financial year whose records may not go yet: a record of the year Y goes
 * once `months` have passed since Y ended (its 31 December in UTC). Records dated before it go.
 */
// zone: company – the business year ends on 31 December in the company's zone
const accountingCutoff = (sql: Db, months: number, ahead = sql`interval '0'`) =>
  sql`(date_trunc('year', ((now() + ${ahead}) - make_interval(months => ${months})) at time zone ${ZONE}) at time zone ${ZONE})`;

/**
 * When a payout (alias `p`) was done: paid, at its `paid_at`; one of 0, nothing owed, once its run was released
 *, at the run's `released_at`; else null.
 */
const payoutDone = (sql: Db, p: string) =>
  sql`(case when ${sql(p)}.status = 'paid' then ${sql(p)}.paid_at
    when ${sql(p)}.status = 'released' and ${sql(p)}.amount_cents = 0
      then (select r.released_at from marketplace_payout_runs r where r.id = ${sql(p)}.run_id) end)`;

/**
 * When a ledger entry was paid out to the organisation, the start of its retention: the sale itself when the provider
 * settled the share there (`settled`); else the confirmed payout that carried it (status paid, `paid_at`, from the
 * provider's run or marked paid in the console; one of 0 once released). A payout that failed afterwards was booked back as an adjustment
 * (`payout_failed:<id>`), which a later payout carries: then that one's payment. Null while not paid out: the
 * entry stays, also past seven years (a null is never before the cutoff).
 */
const entryPaidOut = (
  sql: Db,
) => sql`(case when marketplace_entries.settled then marketplace_entries.occurred_at else coalesce(
  (select ${payoutDone(sql, "p")} from marketplace_payouts p where p.id = marketplace_entries.payout_id),
  (select q.paid_at from marketplace_payouts f
     join marketplace_entries a on a.source_id = 'payout_failed:' || f.id::text
     join marketplace_payouts q on q.id = a.payout_id and q.status = 'paid'
   where f.id = marketplace_entries.payout_id and f.status = 'failed')) end)`;

/** Every accounting record the sweep removes, with the date its period counts from (`at`). */
function accountingRecords(sql: Db): { table: string; at: Fragment; done: Fragment }[] {
  return [
    { table: "accounting_archive", at: sql`occurred_at`, done: sql`true` },
    { table: "platform_payments", at: sql`occurred_at`, done: sql`true` },
    // A ledger entry counts from when the organisation got its share: at the sale
    // when the provider settled it there, else when the platform's payout of it was confirmed paid. Not yet paid out it
    // still counts for the organisation's balance and stays.
    { table: "marketplace_entries", at: entryPaidOut(sql), done: sql`true` },
    { table: "marketplace_invoices", at: sql`issued_at`, done: sql`true` },
    // An invoice goes once no corrective invoice of it is kept (ADR 0552): the correction names it. Nor while a ledger
    // entry still points to it: the entry would lose its invoice and its month look open again, invoiced twice. Nor while
    // a credit note names it (ADR 0552 addendum): the credit note is printed with its number.
    {
      table: "marketplace_commission_invoices",
      at: sql`issued_at`,
      done: sql`not exists (select 1 from marketplace_commission_invoices c where c.corrects_id = marketplace_commission_invoices.id)
        and not exists (select 1 from marketplace_entries e where e.commission_invoice_id = marketplace_commission_invoices.id)
        and not exists (select 1 from marketplace_commission_credit_refs r where r.invoice_id = marketplace_commission_invoices.id)`,
    },
    // A payout goes after the entries it paid (they go first, above): never while one still names it.
    {
      table: "marketplace_payouts",
      at: sql`coalesce(${payoutDone(sql, "marketplace_payouts")}, created_at)`,
      done: sql`(status in ('paid', 'failed', 'cancelled') or (status = 'released' and amount_cents = 0))
        and not exists (select 1 from marketplace_entries e where e.payout_id = marketplace_payouts.id)`,
    },
    {
      table: "marketplace_payout_runs",
      at: sql`prepared_at`,
      done: sql`status in ('released', 'cancelled') and not exists (select 1 from marketplace_payouts p where p.run_id = marketplace_payout_runs.id)`,
    },
    {
      table: "course_feature_orders",
      at: sql`coalesce(paid_at, created_at)`,
      done: sql`pay = 'money' and status <> 'pending'`,
    },
    {
      table: "course_orders",
      at: sql`coalesce(paid_at, created_at)`,
      done: sql`pay = 'money' and status in ('done', 'failed', 'cancelled', 'refunded', 'expired')`,
    },
    {
      table: "premium_subscriptions",
      at: sql`coalesce(period_end, created_at)`,
      done: sql`status in ('ended', 'expired', 'withdrawn')`,
    },
  ];
}

/**
 * The plan, add-on and order rows of an erased organisation: kept like
 * booking records, ten years after the end of their financial year, with no person in them (the
 * erasure empties those fields); never less than the plan's period for accounting records.
 */
export const ORGANISATION_BILLING_MONTHS = 120;
function organisationBillingRecords(sql: Db): { table: string; at: Fragment; done: Fragment }[] {
  return [
    {
      table: "organisation_subscription_addons",
      at: sql`coalesce(ended_at, ends_at, active_from, requested_at)`,
      done: sql`tenant_id is null`,
    },
    { table: "organisation_addon_orders", at: sql`coalesce(paid_at, created_at)`, done: sql`tenant_id is null` },
    {
      table: "organisation_subscriptions",
      at: sql`coalesce(period_end, started_at, created_at)`,
      done: sql`tenant_id is null and not exists (select 1 from organisation_subscription_addons a where a.subscription_id = organisation_subscriptions.id)`,
    },
  ];
}

/** Deletes the accounting records past their period; how many went. */
export async function sweepAccounting(sql: Sql, months: number): Promise<number> {
  let total = 0;
  for (const r of organisationBillingRecords(sql)) {
    const m = Math.max(months, ORGANISATION_BILLING_MONTHS);
    total += await deleteInBatches(
      sql,
      r.table,
      (limit) =>
        sql`select id from ${sql(r.table)} where ${r.at} < ${accountingCutoff(sql, m)} and (${r.done}) limit ${limit}`,
    );
  }
  for (const r of accountingRecords(sql)) {
    total += await deleteInBatches(
      sql,
      r.table,
      (limit) =>
        sql`select id from ${sql(r.table)} where ${r.at} < ${accountingCutoff(sql, months)} and (${r.done}) limit ${limit}`,
    );
  }
  return total;
}

/** What of the accounting records is due now, within 30 days, and when the next goes. */
export async function forecastAccounting(sql: Sql, months: number): Promise<Forecast> {
  let dueNow = 0,
    within30Days = 0;
  let next: Date | null = null;
  const kinds = [
    ...accountingRecords(sql).map((r) => ({ ...r, m: months })),
    ...organisationBillingRecords(sql).map((r) => ({ ...r, m: Math.max(months, ORGANISATION_BILLING_MONTHS) })),
  ];
  for (const r of kinds) {
    const [row] = await sql<{ due: number; soon: number; oldest: Date | null }[]>`
      select count(*) filter (where ${r.at} < ${accountingCutoff(sql, r.m)})::int as due,
        count(*) filter (where ${r.at} < ${accountingCutoff(sql, r.m, sql`interval '30 days'`)})::int as soon,
        min(${r.at}) filter (where ${r.at} >= ${accountingCutoff(sql, r.m)}) as oldest
      from ${sql(r.table)} where (${r.done})`;
    dueNow += row!.due;
    within30Days += row!.soon;
    if (row!.oldest) {
      // zone: company – the oldest record's business year ends in the company's zone
      const [n] = await sql<
        { at: Date }[]
      >`select ((date_trunc('year', ${row!.oldest}::timestamptz at time zone ${ZONE}) + interval '1 year'
        + make_interval(months => ${r.m})) at time zone ${ZONE}) as at`;
      if (!next || n!.at < next) next = n!.at;
    }
  }
  const nextAt = dueNow ? new Date().toISOString() : (next?.toISOString() ?? null);
  return { dueNow, within30Days, nextAt };
}
