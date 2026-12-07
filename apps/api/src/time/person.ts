import type { Redis } from "ioredis";
import type postgres from "postgres";
import type { Sql, Tx } from "../db/client.js";
import { localDay, periodOf, type Day, type Period, type PeriodKind } from "./calendar.js";
import { now } from "./clock.js";
import { zonesOfUsers } from "./person-zone.js";
import { platformTimeZone } from "./platform-zone.js";

type Fragment = postgres.PendingQuery<postgres.Row[]>;

/**
 * Stage 2 of ADR 0535 for a person: their own day quotas (the platform's AI, voice, model downloads, the live tutor,
 * the presenter) count in their day, and a deadline with a date alone (Pro given by hand "until 15 March") ends at
 * 24:00 in their zone. Their zone is the chain of zones.ts: chosen, else their device's, else their organisation's,
 * else the platform's.
 */

/**
 * SQL: a person's effective zone from an `accounts` row and the `tenants` row of their organisation, as zones.ts
 * effectiveZone reads it, for a statement that reads the account anyway (no round trip of its own). Both values are
 * IANA names: they are checked when written (person-zone.ts, detect-zone.ts).
 */
export const personZoneSql = (sql: Sql | Tx, account = "a", tenant = "t"): Fragment =>
  sql`coalesce(${sql(`${account}.time_zone`)}, ${sql(`${account}.detected_time_zone`)}, ${sql(`${tenant}.time_zone`)}, ${platformTimeZone()})`;

/** SQL: the person's calendar day now, as a date, for the account and organisation rows of personZoneSql. */
export const personTodaySql = (sql: Sql | Tx, account = "a", tenant = "t"): Fragment =>
  sql`(${now()}::timestamptz at time zone ${personZoneSql(sql, account, tenant)})::date`;

/**
 * SQL: whether a manual plan's last day (`until`, a date) has not passed for the account of `accountIdColumn`:
 * it runs until 24:00 in the person's zone (ADR 0535, R10/R21). Null is open-ended.
 */
export const untilNotPassedSql = (sql: Sql | Tx, untilColumn: string, accountIdColumn: string): Fragment =>
  sql`(${sql(untilColumn)} is null or ${sql(untilColumn)} >= (select ${personTodaySql(sql, "pa", "pt")}
    from accounts pa left join tenants pt on pt.id = pa.tenant_id where pa.id = ${sql(accountIdColumn)}))`;

/** A person's period of `kind` (their month for Pro's points, their month's report) holding `at`, in `zone`. */
export function personPeriod(zone: string, kind: PeriodKind, at: Date = now()): Period & { zone: string } {
  return { ...periodOf(kind, zone, at), zone };
}

/** A person's day: its key ("YYYY-MM-DD") and when it began for them. */
export interface PersonDay {
  key: Day;
  start: Date;
}

/** How long Redis keeps a person's day and its counters: a day may last up to 50 hours across a change of zone. */
export const PERSON_DAY_SECONDS = 3 * 24 * 3600;

/**
 * The person's day, kept in Redis (`pday:<who>`: day, start, end) so that it never runs backwards and never begins
 * twice (ADR 0535, addendum Z4b):
 * - the day in their zone now is the same or earlier (they moved west): the running day goes on, from its start; it
 *   grows longer until their new zone reaches a later day;
 * - it is later (midnight, or they moved east): that day begins, at midnight in their zone, or at the moment of the
 *   change when the running day had not ended yet, so what was used before belongs to the day before.
 * Every calendar day of a person has one counter at most, and none is skipped while it runs. With a counter
 * (`counter` + `:<day>`), the same call adds `by` to it on that day and returns its total.
 */
const SCRIPT = `
local s = redis.call('HMGET', KEYS[1], 'day', 'start', 'end')
local day, start = s[1], s[2]
if not day or ARGV[1] > day then
  start = ARGV[2]
  if day and tonumber(s[3]) > tonumber(start) then
    start = tostring(math.min(tonumber(ARGV[4]), tonumber(s[3])))
    if tonumber(start) < tonumber(ARGV[2]) then start = ARGV[2] end
  end
  day = ARGV[1]
  redis.call('HSET', KEYS[1], 'day', day, 'start', start, 'end', ARGV[3])
end
redis.call('EXPIRE', KEYS[1], ARGV[5])
local n = false
if KEYS[2] then
  local counter = KEYS[2] .. ':' .. day
  n = redis.call('INCRBYFLOAT', counter, ARGV[6])
  redis.call('EXPIRE', counter, ARGV[5])
end
return {day, start, n}
`;

async function run(
  redis: Redis,
  who: string,
  zone: string,
  at: Date,
  counter?: { key: string; by: number },
): Promise<PersonDay & { total: number }> {
  const today = periodOf("day", zone, at);
  const keys = counter ? [`pday:${who}`, counter.key] : [`pday:${who}`];
  const args = [today.key, today.start.getTime(), today.next.getTime(), at.getTime(), PERSON_DAY_SECONDS];
  const [key, start, total] = (await redis.eval(
    SCRIPT,
    keys.length,
    ...keys,
    ...args,
    ...(counter ? [counter.by] : []),
  )) as [string, string, string | null];
  return { key, start: new Date(Number(start)), total: Number(total ?? 0) };
}

/** The person's day now (`who`: `a:<account>` or `u:<user>`), in their zone `zone`. */
export const personDay = (redis: Redis, who: string, zone: string, at: Date = now()): Promise<PersonDay> =>
  run(redis, who, zone, at);

/**
 * Adds `by` to a person's counter on their day (`<counterKey>:<day>`) and returns the new total with the day. One
 * Redis call: the hot path of the platform's AI (admitPlatformAi) makes no other.
 */
export const countOnPersonDay = (
  redis: Redis,
  who: string,
  zone: string,
  counter: { key: string; by: number },
  at: Date = now(),
): Promise<PersonDay & { total: number }> => run(redis, who, zone, at, counter);

/**
 * When the running day of an organisation's member began for them (`u:<user>`), in their zone: what they used of a
 * daily allowance counts from here (the live tutor, the presenter). Read with the owner's connection: accounts are
 * not visible inside a tenant transaction.
 */
export async function memberDayStart(sql: Sql, redis: Redis, userId: string, at: Date = now()): Promise<Date> {
  const zone = (await zonesOfUsers(sql, [userId])).get(userId) ?? platformTimeZone();
  return (await personDay(redis, `u:${userId}`, zone, at)).start;
}

/**
 * The day a person's day is on when nothing may begin it (booking what a session used afterwards): the day kept in
 * Redis, else the day in `zone`.
 */
export async function personDayKey(redis: Redis, who: string, zone: string, at: Date = now()): Promise<Day> {
  return (await redis.hget(`pday:${who}`, "day")) ?? localDay(zone, at);
}
