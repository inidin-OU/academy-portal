import type { Redis } from "ioredis";
import { requireAiForAccount, type AiUse } from "../policy/learner.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { Day } from "../time/calendar.js";
import { operationPeriod } from "../time/operation.js";
import { countOnPersonDay, personZoneSql, untilNotPassedSql } from "../time/person.js";
import { platformTimeZone } from "../time/platform-zone.js";
import { inPeriodSql } from "../time/sql.js";

/**
 * Premium for free learners (ADR 0087, 0089). A platform account is free unless the platform gave it
 * Premium by hand or the learner subscribes; Premium turns on the functions in PREMIUM_FEATURES
 * over the platform's own keys. Members of an organisation get them through their organisation.
 */
export async function premiumUntil(
  sql: Sql | Tx,
  accountId: string | null | undefined,
): Promise<{ active: boolean; until: string | null; source: "manual" | "subscription" | null }> {
  if (!accountId) return { active: false, until: null, source: null };
  // Pro given by hand runs until 24:00 of its last day in the person's zone (ADR 0535, stage 2).
  const [p] = await sql<{ until: Date | null }[]>`
    select until from platform_plans where account_id = ${accountId} and ${untilNotPassedSql(sql, "until", "account_id")}`;
  // zone: utc – a date column reaches JavaScript as UTC midnight, so its day comes back unchanged
  if (p) return { active: true, until: p.until ? p.until.toISOString().slice(0, 10) : null, source: "manual" };
  // A subscription counts while Stripe calls it trialing, active or past due (Stripe retries the payment then).
  const [s] = await sql<{ periodEnd: Date | null }[]>`
    select period_end from premium_subscriptions where account_id = ${accountId} and status in ('trialing', 'active', 'past_due')
    order by created_at desc limit 1`;
  if (s)
    // Stripe's instant: the web shows it in the viewer's zone (ADR 0535 addendum Z6).
    return { active: true, until: s.periodEnd?.toISOString() ?? null, source: "subscription" };
  return { active: false, until: null, source: null };
}

export const premiumActive = async (sql: Sql | Tx, accountId: string | null | undefined) =>
  (await premiumUntil(sql, accountId)).active;

/**
 * Fair use of the platform's AI by the platform's own learners, free and Pro alike (ADR 0095):
 * requests per account and day of the person (ADR 0535, stage 2), a guard against abuse, not a sales limit; and what the
 * platform's AI may cost in a day altogether. Both are set under
 * Admin console → Pricing (ADR 0096) and read for a minute at a time.
 */
let limits: { requests: number; budgetEur: number; at: number } | null = null;
async function platformAiLimits(sql: Sql | Tx): Promise<{ requests: number; budgetEur: number }> {
  if (limits && Date.now() - limits.at < 60_000) return limits;
  const [s] = await sql<
    { aiDailyRequests: number; aiDailyBudgetEur: string }[]
  >`select ai_daily_requests, ai_daily_budget_eur from premium_settings`;
  limits = { requests: s?.aiDailyRequests ?? 0, budgetEur: Number(s?.aiDailyBudgetEur ?? 0), at: Date.now() };
  return limits;
}
export const aiDailyLimit = async (sql: Sql | Tx): Promise<number> => (await platformAiLimits(sql)).requests;
export const forgetAiDailyLimit = () => {
  limits = null;
  spent = null;
};

/**
 * A platform account whose mailbox nobody proved came from a public course or event registration,
 * which anyone can send for any address: it gets a tenth of the requests until the person confirms.
 */
const UNPROVEN_SHARE = 0.1;

const platformAiCounter = (accountId: string) => `platform:ai:${accountId}`;
/** The counter of an account's platform AI requests on a day of the person; tests set it through this too (ADR 0518). */
export const platformAiDayKey = (accountId: string, day: Day) => `${platformAiCounter(accountId)}:${day}`;

/**
 * What the platform's AI cost today, in euros: the stored cost of each call, else its tokens at the
 * cost assumptions of Admin console → Pricing, so models without prices count too. Read for a minute
 * at a time. Today is the platform's day (ADR 0535, stage 1): the cap is the platform's own.
 */
let spent: { value: number; at: number; day: string } | null = null;
export async function platformAiSpentToday(sql: Sql | Tx): Promise<number> {
  const today = operationPeriod("day");
  if (spent && spent.day === today.key && Date.now() - spent.at < 60_000) return spent.value;
  const [r] = await sql<{ eur: number }[]>`
    select coalesce(sum(coalesce(u.cost_eur,
      ((u.input_tokens + u.cache_read_tokens + u.cache_write_tokens) * coalesce((c.costs ->> 'aiInputPerMillion')::float8, 0)
        + u.output_tokens * coalesce((c.costs ->> 'aiOutputPerMillion')::float8, 0)) / 1000000)), 0)::float8 as eur
    from ai_usage u cross join (select costs from pricing_costs limit 1) c
    where u.provider like 'platform:%' and ${inPeriodSql(sql, "u.created_at", today)}
  `;
  spent = { value: r?.eur ?? 0, at: Date.now(), day: today.key };
  return spent.value;
}

export async function admitPlatformAi(
  sql: Sql | Tx,
  redis: Redis,
  accountId: string,
  use: AiUse = "general",
): Promise<void> {
  // Who may use the AI at all: age group (ADR 0216); what it is for, while the person restricts processing (ADR 0293).
  await requireAiForAccount(sql, accountId, use);
  const { requests, budgetEur } = await platformAiLimits(sql);
  if ((await platformAiSpentToday(sql)) >= budgetEur)
    throw new HttpError(429, "platform_ai_budget", "the platform's AI has reached today's limit; try again tomorrow");
  // The person's zone comes with the row read anyway: the hot path makes no extra query.
  const [a] = await sql<{ unproven: boolean; zone: string }[]>`
    select a.tenant_id is null and a.email_verified_at is null as unproven, ${personZoneSql(sql)} as zone
    from accounts a left join tenants t on t.id = a.tenant_id where a.id = ${accountId}`;
  const max = a?.unproven ? Math.max(1, Math.floor(requests * UNPROVEN_SHARE)) : requests;
  // One Redis call: the person's day, which never runs backwards, and its counter (ADR 0535, addendum Z4b).
  const zone = a?.zone ?? platformTimeZone();
  const { total } = await countOnPersonDay(redis, `a:${accountId}`, zone, { key: platformAiCounter(accountId), by: 1 });
  if (total > max) throw new HttpError(429, "premium_limit", "today's AI requests are used up; try again tomorrow");
}
