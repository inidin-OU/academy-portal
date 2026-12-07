/** The minutes a person may speak with the AI each day, what they used, and their course bonus. */
import type { Redis } from "ioredis";
import { premiumActive } from "../../auth/premium.js";
import type { Claims } from "../../auth/plugin.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { Day } from "../../time/calendar.js";
import { PERSON_DAY_SECONDS, personDay } from "../../time/person.js";
import { zonesOfUsers } from "../../time/person-zone.js";
import { platformTimeZone } from "../../time/platform-zone.js";
import { zoneOfPerson } from "../../time/zones.js";

/** Speech in the conversation mode is counted at about this many characters a second. */
export const SPOKEN_CHARS_PER_SECOND = 15;
/** A language course a person owns brings this many minutes of its own (ADR 0204). */
export const COURSE_BONUS_MINUTES = 60;

/** The count of a person's seconds on one of their days: `who` is `a:<account>` or `u:<user>`. */
export const voiceKey = (who: string, day: Day) => `voice:seconds:${who}:${day}`;

/**
 * The day a person's seconds count on now: their day in their zone (ADR 0535, stage 2), which never runs backwards
 * (time/person.ts). The platform's minutes go by the account, an organisation's by the membership's person.
 */
async function voiceDay(sql: Sql, redis: Redis, who: string, account: string | null, user: string): Promise<Day> {
  const zone = who.startsWith("a:")
    ? await zoneOfPerson(sql, account ?? user)
    : ((await zonesOfUsers(sql, [user])).get(user) ?? platformTimeZone());
  return (await personDay(redis, who, zone)).key;
}

/** A person's minutes today: the limit, what was used, and whose count and bonus they are. */
export interface VoiceMinutes {
  /** Minutes today: the daily ones plus what is left of the bonus (null: no limit). */
  limit: number | null;
  used: number;
  key: string;
  /** Whose minutes: `a:<account>` (the platform's) or `u:<user>` (an organisation's). */
  who: string;
  /** The daily minutes alone; past them, seconds come out of the bonus. */
  daily: number | null;
  /** Whose bonus: the account (platform) or the organisation's user. */
  owner: { account: string } | { user: string; tenant: string };
}

/** A person's daily minutes (null: no limit) and their course bonus in seconds, with what was used of it. */
interface Allowance {
  daily: number | null;
  bonus: number;
  bonusUsed: number;
}

/** The platform's minutes (free or Pro) and, for an account, the bonus of its own language courses. */
async function platformAllowance(sql: Sql, account: string | null): Promise<Allowance> {
  let bonus = 0;
  let bonusUsed = 0;
  const [s] = await sql<
    { free: number; pro: number }[]
  >`select voice_minutes_free as free, voice_minutes_pro as pro from premium_settings`;
  const daily = (await premiumActive(sql, account)) ? (s?.pro ?? 30) : (s?.free ?? 10);
  if (account) {
    const [b] = await sql<{ courses: number; used: string }[]>`
      select (select count(*)::int from courses where owner_account_id = ${account} and target_language is not null) as courses,
             (select voice_bonus_used_seconds from accounts where id = ${account}) as used`;
    bonus = (b?.courses ?? 0) * COURSE_BONUS_MINUTES * 60;
    bonusUsed = Number(b?.used ?? 0);
  }
  return { daily, bonus, bonusUsed };
}

/** The organisation's limit per person and, when there is one, the bonus of the user's own language courses. */
async function organisationAllowance(sql: Sql, user: Claims): Promise<Allowance> {
  let bonus = 0;
  let bonusUsed = 0;
  const [t] = await sql<
    { perPerson: number | null }[]
  >`select voice_minutes_per_person as per_person from tenants where id = ${user.tid}`;
  const daily = t?.perPerson ?? null;
  if (daily !== null) {
    const [b] = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<{ courses: number; used: string }[]>`
      select (select count(*)::int from courses where owner_user_id = ${user.sub} and target_language is not null) as courses,
             (select voice_bonus_used_seconds from users where id = ${user.sub}) as used`,
    );
    bonus = (b?.courses ?? 0) * COURSE_BONUS_MINUTES * 60;
    bonusUsed = Number(b?.used ?? 0);
  }
  return { daily, bonus, bonusUsed };
}

/**
 * The minutes a person may speak with the AI today in the conversation mode (ADR 0202), and how
 * many they used: heard and spoken seconds together, per day of the person. The platform's accounts and its
 * own learners have Admin console → Pricing's minutes (free or Pro); an organisation's people the limit
 * its administrators set (none when unset). Each language course the person owns adds 60 minutes
 * of its own, used once the day's are gone (ADR 0204).
 */
export async function voiceMinutes(sql: Sql, redis: Redis, user: Claims, platform: boolean): Promise<VoiceMinutes> {
  const account = user.kind === "account" ? user.sub : (user.acc ?? null);
  const who = platform ? `a:${account ?? user.sub}` : `u:${user.sub}`;
  const key = voiceKey(who, await voiceDay(sql, redis, who, account, user.sub));
  const owner: VoiceMinutes["owner"] = platform
    ? { account: account ?? user.sub }
    : { user: user.sub, tenant: user.tid };
  const { daily, bonus, bonusUsed } = platform
    ? await platformAllowance(sql, account)
    : await organisationAllowance(sql, user);
  const usedSeconds = Number((await redis.get(key)) ?? 0);
  // Today's limit: the daily minutes, plus the bonus as it stood this morning (what was used of it today counts back in).
  const bonusToday = daily === null ? 0 : Math.max(0, usedSeconds - daily * 60);
  const limit = daily === null ? null : daily + Math.max(0, bonus - bonusUsed + bonusToday) / 60;
  return {
    limit: limit === null ? null : Math.round(limit * 10) / 10,
    used: Math.round((usedSeconds / 60) * 10) / 10,
    key,
    who,
    daily,
    owner,
  };
}

/**
 * Seconds of relayed live sessions not booked yet (ADR 0358): an open one counts with its whole time,
 * an ended one with what the node recorded, until the sweep books it. So a second session can't get
 * the minutes the first one is still using.
 */
export async function heldSeconds(sql: Sql, who: string): Promise<number> {
  const [row] = await sql<{ held: number }[]>`
    select coalesce(sum(case when ended_at is null then max_seconds else least(coalesce(seconds, 0), max_seconds) end), 0)::int as held
    from relay_sessions
    where minutes_owner = ${who} and charge is not null and charged_at is null
      and (ended_at is not null or connected_at is not null or connect_by > now())
      and created_at > now() - interval '1 day'
  `;
  return row?.held ?? 0;
}

/** Today's minutes for a new live session: what was used, plus what relayed sessions still hold. */
export async function liveVoiceMinutes(sql: Sql, redis: Redis, user: Claims, platform: boolean): Promise<VoiceMinutes> {
  const m = await voiceMinutes(sql, redis, user, platform);
  const held = await heldSeconds(sql, m.who);
  return held > 0 ? { ...m, used: Math.round((m.used + held / 60) * 10) / 10 } : m;
}

/** Whether minutes are left. */
export const minutesLeft = (m: { limit: number | null; used: number }) => m.limit === null || m.used < m.limit;

/** 429 when today's minutes are used. */
export function admitVoice(m: { limit: number | null; used: number }) {
  if (!minutesLeft(m))
    throw new HttpError(429, "voice_minutes", "today's minutes for speaking with the AI are used up");
}

/** Adds heard or spoken seconds to today's count; past the daily minutes they come out of the bonus. */
export async function spendVoice(sql: Sql, redis: Redis, m: VoiceMinutes, seconds: number) {
  if (seconds <= 0) return;
  const after = Number(await redis.incrbyfloat(m.key, seconds));
  await redis.expire(m.key, PERSON_DAY_SECONDS);
  if (m.daily === null) return;
  const over = Math.min(seconds, Math.max(0, after - m.daily * 60));
  if (over <= 0) return;
  if ("account" in m.owner)
    await sql`update accounts set voice_bonus_used_seconds = voice_bonus_used_seconds + ${over} where id = ${m.owner.account}`;
  else {
    const o = m.owner;
    await withTenant(
      sql,
      { tenantId: o.tenant },
      (tx) => tx`update users set voice_bonus_used_seconds = voice_bonus_used_seconds + ${over} where id = ${o.user}`,
    );
  }
}
