import type postgres from "postgres";
import type { Locale } from "@academy/contracts";
import type { Config } from "../config.js";
import type { Sql, Tx } from "../db/client.js";
import { consoleHas, consoleTickets } from "../db/console-schema.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { siteNameOf } from "../auth/invitations.js";
import { REVOKE_FOREVER, revokeAccount } from "../auth/plugin.js";
import { platformAudit } from "../auth/platform.js";
import { eraseAccount, eraseMembership, type EraseDeps } from "../compliance/erase.js";
import { deleteErasedFiles, erasableKey } from "../compliance/erasure-files.js";
import { noticeMembers, notifyRecipients } from "../compliance/recipients.js";
import { now } from "../time/clock.js";
import { operationDailyRun } from "../time/operation.js";
import { untilNotPassedSql } from "../time/person.js";
import { COMPANY_TIME_ZONE } from "../time/zones.js";

/**
 * Retention periods for the platform's own data (ADR 0324). The plan is a table (`platform_retention_plan`): one row per kind, with its period,
 * from when it counts and what happens then. Once a day after 03:00 platform time the sweep carries out the
 * kinds it is responsible for (`done_by = 'sweep'`) and records the run with counts only, and with
 * what is due next, which the admin console shows:
 *
 * - inactive free accounts: 24 months without signing in, an email 30 days before, then erased like a
 *   deletion by the person (memberships, account, files; the organisations are told). Signing in
 *   takes the notice back. Organisations' own accounts, the platform's team, a running Pro
 *   subscription and a restriction the person asked for (Art. 18) keep an account;
 * - accounting records: seven years after the end of their financial year (applicable accounting requirements
 *   § 12), the payments ledger, the marketplace's invoices, payouts and entries, the platform's own
 *   orders and subscriptions, and the locked accounting archive; then deleted. An erased
 *   organisation's plan, add-on and order rows ten years, with no person in them;
 * - the records of AI calls the platform served (13 months), the platform queue's support tickets
 *   three years after closing with their attachments, declarations to cancel or withdraw after three
 *   years.
 *
 * The organisations' retention (engine.ts, ADR 0057) is theirs and stays as it is. Server logs,
 * backups, companion conversations and the erasure of accounts are kept by others; the plan lists
 * them so the console shows the whole picture.
 */

export const SWEPT_KINDS = [
  "inactive_accounts",
  "accounting_records",
  "ai_usage",
  "support_tickets",
  "declarations",
] as const;
export type SweptKind = (typeof SWEPT_KINDS)[number];

/** How much one run does at most per kind; the next day's run goes on. */
const BATCH = 1000;
const MAX_BATCHES = 50;
const MAX_ERASURES = 50;
const MAX_NOTICES = 500;
// zone: company – the company's records: their periods end with its business year, in its zone
const ZONE = COMPANY_TIME_ZONE;

export interface PlanRow {
  kind: string;
  position: number;
  periodHours: number | null;
  periodDays: number | null;
  periodMonths: number | null;
  countedFrom: string | null;
  noticeDays: number | null;
  action: string;
  doneBy: string;
}

/** What is due of a kind: now, within 30 days, and the earliest moment anything goes. */
export interface Forecast {
  dueNow: number;
  within30Days: number;
  nextAt: string | null;
  /** Inactive accounts: mailed and waiting for their date. */
  notified?: number;
  /** Inactive accounts: to be mailed within 30 days. */
  toNotify30Days?: number;
}

export type PlatformRetentionDeps = EraseDeps & {
  mailer: Mailer;
  config: Config;
  log: {
    info?(obj: unknown, msg?: string): void;
    warn(obj: unknown, msg?: string): void;
    error(obj: unknown, msg?: string): void;
  };
};

type Db = Sql | Tx;
type Fragment = postgres.PendingQuery<postgres.Row[]>;

export async function retentionPlan(sql: Db): Promise<PlanRow[]> {
  return sql<
    PlanRow[]
  >`select kind, position, period_hours, period_days, period_months, counted_from, notice_days, action, done_by
    from platform_retention_plan order by position`;
}

/** Deletes in batches of ids the fragment selects (column `id`), at most MAX_BATCHES of them. */
async function deleteInBatches(sql: Sql, table: string, ids: (limit: number) => Fragment): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const done = await sql`delete from ${sql(table)} where id in (${ids(BATCH)})`;
    total += done.count;
    if (done.count < BATCH) break;
  }
  return total;
}

// ── Accounting records ─────────────────────────────────────────────────────

/**
 * The first moment of the financial year whose records may not go yet: a record of the year Y goes
 * once `months` have passed since Y ended (its 31 December in UTC). Records dated before it go.
 */
const accountingCutoff = (sql: Db, months: number, ahead = sql`interval '0'`) =>
  sql`(date_trunc('year', ((now() + ${ahead}) - make_interval(months => ${months})) at time zone ${ZONE}) at time zone ${ZONE})`;

/**
 * When a payout (alias `p`) was done: paid, at its `paid_at`; one of 0, nothing owed, once its run was released
 * (decided by the coordinator, 03.12.2026), at the run's `released_at`; else null.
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
    // A ledger entry counts from when the organisation got its share (decided by the user, 03.12.2026): at the sale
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

async function sweepAccounting(sql: Sql, months: number): Promise<number> {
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

async function forecastAccounting(sql: Sql, months: number): Promise<Forecast> {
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

// ── Inactive free accounts ─────────────────────────────────────────────────

/** The last time anyone used the account: its sign-in, a membership's sign-in, or its creation. */
const lastUse = (sql: Db) =>
  sql`greatest(a.created_at, a.last_sign_in_at, (select max(u.last_sign_in_at) from users u where u.account_id = a.id))`;

/**
 * The accounts the 24 months apply to: the platform's own (free learners, Pro), not an
 * organisation's, and none that is staff anywhere; none with a running Pro subscription (a contract) or Pro the platform
 * gave by hand (`platform_plans`, ADR 0087) that has not ended, none
 * whose person restricted the processing of their data (Art. 18: they asked us to keep it).
 */
const freeAccount = (sql: Db) => sql`a.tenant_id is null
  and not exists (select 1 from users m where m.account_id = a.id and not m.external and m.erased_at is null)
  and not exists (select 1 from premium_subscriptions s where s.account_id = a.id
    and (s.status in ('trialing', 'active', 'past_due') or s.period_end > now()))
  and not exists (select 1 from platform_plans pp where pp.account_id = a.id
    and ${untilNotPassedSql(sql, "pp.until", "a.id")})
  and not exists (select 1 from person_rights r where r.account_id = a.id and r.restricted_at is not null)
  and a.email not like '%.invalid'`;

interface Person {
  id: string;
  email: string;
  name: string;
  locale: Locale | null;
}

const day = (d: Date, locale: Locale | null) =>
  d.toLocaleDateString(locale ?? "en", { dateStyle: "long", timeZone: ZONE });

/**
 * Erases an account nobody used for 24 months, as its person deleting it would (the compliance
 * routes' DELETE /v1/me/account): every membership (training records stay pseudonymised), the
 * organisations that got their data told (Art. 19), then the account with its content and files.
 */
export async function eraseInactiveAccount(deps: PlatformRetentionDeps, person: Person): Promise<void> {
  const { sql } = deps;
  const members = await sql<
    { id: string; tenantId: string }[]
  >`select id, tenant_id from users where account_id = ${person.id} and erased_at is null`;
  const told = await noticeMembers(sql, person.id);
  for (const m of members) await eraseMembership(deps, m.tenantId, m.id, { id: null });
  await notifyRecipients(
    { sql, mailer: deps.mailer, config: deps.config, log: deps.log },
    { accountId: null, name: "A deleted account", change: "erased", members: told, inactive: true },
  );
  await platformAudit(sql, {
    actorId: null,
    action: "account.erased_inactive",
    target: `account:${person.id}`,
    details: { memberships: members.length },
  });
  await eraseAccount(deps, person.id);
  await revokeAccount(deps.redis, person.id, REVOKE_FOREVER);
  await deps.mailer
    .send(
      renderMail("account_inactive_erased", person.locale, person.email, {
        name: person.name || person.email,
        organisation: siteNameOf(deps.config),
        link: deps.config.webUrl,
      }),
    )
    .catch((err: unknown) => deps.log.warn({ err }, "the confirmation of an inactive account's erasure was not sent"));
}

async function sweepInactive(
  deps: PlatformRetentionDeps,
  months: number,
  noticeDays: number,
): Promise<{ erased: number; notified: number }> {
  const { sql } = deps;
  const period = sql`make_interval(months => ${months})`;
  // Signed in since the email, or no longer an account the period applies to: the notice is taken back.
  await sql`delete from account_inactivity_notices n using accounts a where a.id = n.account_id
    and (${lastUse(sql)} > n.notified_at or not (${freeAccount(sql)}))`;
  let erased = 0;
  const due = await sql<Person[]>`
    select a.id, a.email, a.name, a.locale from account_inactivity_notices n join accounts a on a.id = n.account_id
    where n.erase_after <= now() and ${lastUse(sql)} <= n.notified_at and ${lastUse(sql)} < now() - ${period} and ${freeAccount(sql)}
    order by n.erase_after limit ${MAX_ERASURES}`;
  for (const p of due) {
    try {
      await eraseInactiveAccount(deps, p);
      erased++;
    } catch (err) {
      deps.log.error({ err, account: p.id }, "an inactive account could not be erased");
    }
  }
  let notified = 0;
  const toTell = await sql<(Person & { eraseAfter: Date })[]>`
    select a.id, a.email, a.name, a.locale,
      greatest(now() + make_interval(days => ${noticeDays}), ${lastUse(sql)} + ${period}) as erase_after
    from accounts a
    where ${freeAccount(sql)} and ${lastUse(sql)} < now() - ${period} + make_interval(days => ${noticeDays})
      and not exists (select 1 from account_inactivity_notices n where n.account_id = a.id)
    order by ${lastUse(sql)} limit ${MAX_NOTICES}`;
  for (const p of toTell) {
    try {
      await deps.mailer.send(
        renderMail("account_inactive", p.locale, p.email, {
          name: p.name || p.email,
          organisation: siteNameOf(deps.config),
          when: day(p.eraseAfter, p.locale),
          link: `${deps.config.webUrl}/login`,
        }),
      );
      // Recorded once the email went: no erasure without it.
      await sql`insert into account_inactivity_notices (account_id, erase_after) values (${p.id}, ${p.eraseAfter}) on conflict do nothing`;
      notified++;
    } catch (err) {
      deps.log.warn({ err, account: p.id }, "the notice to an inactive account was not sent; tried again tomorrow");
    }
  }
  return { erased, notified };
}

async function forecastInactive(sql: Sql, months: number, noticeDays: number): Promise<Forecast> {
  const period = sql`make_interval(months => ${months})`;
  const [n] = await sql<{ due: number; soon: number; notified: number; next: Date | null }[]>`
    select count(*) filter (where erase_after <= now())::int as due, count(*) filter (where erase_after <= now() + interval '30 days')::int as soon,
      count(*)::int as notified, min(erase_after) as next
    from account_inactivity_notices`;
  const [t] = await sql<{ n: number }[]>`
    select count(*)::int as n from accounts a
    where ${freeAccount(sql)} and ${lastUse(sql)} < now() - ${period} + make_interval(days => ${noticeDays + 30})
      and not exists (select 1 from account_inactivity_notices x where x.account_id = a.id)`;
  return {
    dueNow: n!.due,
    within30Days: n!.soon,
    nextAt: n!.next?.toISOString() ?? null,
    notified: n!.notified,
    toNotify30Days: t!.n,
  };
}

// ── AI usage, tickets, declarations ────────────────────────────────────────

/** The records of AI calls that are the platform's: without an organisation, or served by the platform's AI (ADR 0313). */
const platformAiUsage = (sql: Db) => sql`(ai_usage.tenant_id is null or coalesce(ai_usage.served_by_platform,
  exists (select 1 from users x where x.id = ai_usage.user_id and x.external)))`;

/** The console's log of total AI outages (ADR 0547) past the months of the AI records, in batches like the others. */
export async function sweepOutages(sql: Sql, months: number): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const done = await sql`delete from platform.ai_outages where id in (
      select id from platform.ai_outages where last_at < now() - make_interval(months => ${months}) limit ${BATCH})`;
    total += done.count;
    if (done.count < BATCH) break;
  }
  return total;
}

/**
 * Platform tickets three years after closing (the console's tickets_sweep decides and deletes them,
 * its ADR 0004); their attachments' files are queued for the store in the same transaction.
 */
async function sweepTickets(deps: PlatformRetentionDeps, months: number): Promise<number> {
  const { sql } = deps;
  if (!(await consoleTickets(sql))) return 0;
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const n = await sql.begin(async (tx) => {
      const [r] = await tx<
        { r: { deleted: number; withFiles: string[] } }[]
      >`select platform.tickets_sweep(${months}, 200) as r`;
      const out = r?.r ?? { deleted: 0, withFiles: [] };
      const keys = out.withFiles
        .map((id) => `tickets/${id}`)
        .filter(erasableKey)
        .map((k) => ({ objectKey: k }));
      if (keys.length) await tx`insert into erasure_file_cleanup ${tx(keys, "objectKey")} on conflict do nothing`;
      return out.deleted;
    });
    total += n;
    if (n < 200) break;
  }
  if (total) await deleteErasedFiles(deps);
  return total;
}

/** What the console's sweep of platform tickets will take (its tickets_sweep_forecast). */
async function forecastTickets(sql: Sql, months: number): Promise<Forecast> {
  if (!(await consoleTickets(sql))) return { dueNow: 0, within30Days: 0, nextAt: null };
  const [r] = await sql<{ r: Forecast }[]>`select platform.tickets_sweep_forecast(${months}) as r`;
  return r?.r ?? { dueNow: 0, within30Days: 0, nextAt: null };
}

/** Due now, within 30 days, and the earliest moment, for rows dated by `at` that go `months` later. */
async function forecastDated(
  sql: Sql,
  months: number,
  table: string,
  at: Fragment,
  where: Fragment,
): Promise<Forecast> {
  const period = sql`make_interval(months => ${months})`;
  const [row] = await sql<{ due: number; soon: number; next: Date | null }[]>`
    select count(*) filter (where ${at} < now() - ${period})::int as due,
      count(*) filter (where ${at} < now() + interval '30 days' - ${period})::int as soon,
      min(${at}) + ${period} as next
    from ${sql(table)} where ${where}`;
  return { dueNow: row!.due, within30Days: row!.soon, nextAt: row!.next?.toISOString() ?? null };
}

// ── The run ────────────────────────────────────────────────────────────────

/**
 * Takes the platform's day for its scheduled retention run, once it is past 03:00 on that day, the platform's day
 * and time (ADR 0535, stage 1). Null before 03:00 and when another worker took the day already.
 */
export async function claimRetentionDay(sql: Sql, at: Date = now()): Promise<{ id: string } | null> {
  const due = operationDailyRun(3, at);
  if (!due.due) return null;
  const [row] = await sql<{ id: string }[]>`
    insert into platform_retention_runs (day) values (${due.day}::date) on conflict (day) do nothing returning id`;
  return row ?? null;
}

/**
 * One run of the platform's retention. Scheduled: at most once per day, after 03:00, the platform's day and
 * time (ADR 0535, stage 1: the run is the platform's own; 03:00 Paris is 01:00Z in summer, 02:00Z in winter; a second
 * worker finds the day taken and does nothing). `manual`: at once, as a run of its own (tests, an
 * operator). Each kind runs on its own: one failing doesn't stop the others; it is named in the
 * run's `failed`. Returns the counts, or null when no run was due.
 */
export async function runPlatformRetention(
  deps: PlatformRetentionDeps,
  opts: { manual?: boolean } = {},
): Promise<Record<string, number> | null> {
  const { sql } = deps;
  const run = opts.manual
    ? (await sql<{ id: string }[]>`insert into platform_retention_runs default values returning id`)[0]
    : await claimRetentionDay(sql);
  if (!run) return null;
  const plan = new Map((await retentionPlan(sql)).map((p) => [p.kind, p]));
  const counts: Record<string, number> = {};
  const forecast: Record<string, Forecast> = {};
  const failed: string[] = [];
  const months = (kind: SweptKind) => {
    const p = plan.get(kind);
    return p && p.doneBy === "sweep" && p.periodMonths ? p.periodMonths : null;
  };
  const step = async (kind: SweptKind, fn: (m: number) => Promise<void>) => {
    const m = months(kind);
    if (m === null) return;
    try {
      await fn(m);
    } catch (err) {
      failed.push(kind);
      deps.log.error({ err, kind }, "the platform's retention failed for a kind");
    }
  };

  await step("inactive_accounts", async (m) => {
    const notice = plan.get("inactive_accounts")!.noticeDays ?? 30;
    const r = await sweepInactive(deps, m, notice);
    counts.inactive_accounts = r.erased;
    counts.inactive_accounts_notified = r.notified;
    forecast.inactive_accounts = await forecastInactive(sql, m, notice);
  });
  await step("accounting_records", async (m) => {
    counts.accounting_records = await sweepAccounting(sql, m);
    forecast.accounting_records = await forecastAccounting(sql, m);
  });
  await step("ai_usage", async (m) => {
    counts.ai_usage = await deleteInBatches(
      sql,
      "ai_usage",
      (limit) =>
        sql`select id from ai_usage where created_at < now() - make_interval(months => ${m}) and ${platformAiUsage(sql)} limit ${limit}`,
    );
    forecast.ai_usage = await forecastDated(sql, m, "ai_usage", sql`created_at`, platformAiUsage(sql));
    // The total outages of the platform's AI chains (ADR 0547), in the console's log: kept as long as the records of
    // the calls, counted from a minute's last failure. Not there without the console's schema.
    if (await consoleHas(sql, "ai_outages")) counts.ai_outages = await sweepOutages(sql, m);
  });
  await step("support_tickets", async (m) => {
    counts.support_tickets = await sweepTickets(deps, m);
    forecast.support_tickets = await forecastTickets(sql, m);
  });
  await step("declarations", async (m) => {
    counts.declarations = await deleteInBatches(
      sql,
      "premium_terminations",
      (limit) =>
        sql`select id from premium_terminations where received_at < now() - make_interval(months => ${m}) limit ${limit}`,
    );
    forecast.declarations = await forecastDated(sql, m, "premium_terminations", sql`received_at`, sql`true`);
  });

  await sql`update platform_retention_runs set finished_at = now(), counts = ${sql.json(counts)},
    forecast = ${sql.json(forecast as unknown as postgres.JSONValue)}, failed = ${failed} where id = ${run.id}`;
  // The runs themselves: two years are plenty to see what went.
  await sql`delete from platform_retention_runs where started_at < now() - interval '25 months'`;
  deps.log.info?.({ counts, failed }, "platform retention");
  return counts;
}
