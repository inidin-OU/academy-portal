import type { ProInsights } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { addDays, localDay, localWeekday, periodOf } from "../time/calendar.js";
import { vtimezone } from "../time/ical.js";
import { now } from "../time/clock.js";
import { zoneOfPerson } from "../time/zones.js";

/**
 * Pro for learners (ADR 0100): searching the person's own documents for the companion, and the
 * personal insights across every organisation the account learns in.
 */
export interface OwnHit {
  documentId: string;
  title: string;
  heading: string;
  text: string;
}

/** Passages of the person's own documents that share words with the question, best first. */
export async function searchOwnDocuments(sql: Sql, accountId: string, query: string, limit = 3): Promise<OwnHit[]> {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 20);
  if (!words.length) return [];
  const tsquery = words.map((w) => w.replace(/'/g, "")).join(" | ");
  return sql<OwnHit[]>`
    select c.document_id, d.title, c.heading, c.text from pro_document_chunks c join pro_documents d on d.id = c.document_id
    where c.account_id = ${accountId} and d.trashed_at is null and c.tsv @@ to_tsquery('simple', ${tsquery})
    order by ts_rank(c.tsv, to_tsquery('simple', ${tsquery})) desc limit ${limit}`;
}

export async function proInsights(sql: Sql, accountId: string): Promise<ProInsights> {
  // The person's month and days in their zone (ADR 0535, stage 2): statistics only, recounted on every request.
  const zone = await zoneOfPerson(sql, accountId);
  const today = localDay(zone, now());
  const month = periodOf("month", zone, now()).start;
  const orgs = await sql<
    {
      name: string;
      coursesEnrolled: number;
      lessonsCompleted: number;
      lessonsThisMonth: number;
      quizAttemptsThisMonth: number;
      quizAverage: number | null;
    }[]
  >`
    select t.name,
      (select count(*)::int from course_enrollments e where e.user_id = u.id and e.status = 'active') as courses_enrolled,
      (select count(*)::int from lo_progress p where p.user_id = u.id and p.status = 'completed') as lessons_completed,
      (select count(*)::int from lo_progress p where p.user_id = u.id and p.status = 'completed' and p.completed_at >= ${month}) as lessons_this_month,
      (select count(*)::int from quiz_attempts q where q.user_id = u.id and q.created_at >= ${month}) as quiz_attempts_this_month,
      (select round(avg(q.score) * 100)::int from quiz_attempts q where q.user_id = u.id and q.created_at >= ${month}) as quiz_average
    from users u join tenants t on t.id = u.tenant_id where u.account_id = ${accountId} and u.erased_at is null order by t.name`;
  // Days with any learning trace, from all memberships and the flashcards (120 days, so a run of 100 shows).
  const days = await sql<{ day: string }[]>`select distinct day::text from (
      select (p.updated_at at time zone ${zone})::date as day from lo_progress p join users u on u.id = p.user_id where u.account_id = ${accountId} and p.updated_at > now() - interval '120 days'
      union select (q.created_at at time zone ${zone})::date from quiz_attempts q join users u on u.id = q.user_id where u.account_id = ${accountId} and q.created_at > now() - interval '120 days'
      union select (x.stored_at at time zone ${zone})::date from xapi_statements x join users u on u.id = x.user_id where u.account_id = ${accountId} and x.stored_at > now() - interval '120 days'
      union select (r.reviewed_at at time zone ${zone})::date from pro_reviews r where r.account_id = ${accountId} and r.reviewed_at > now() - interval '120 days'
    ) d order by day desc`;
  const set = new Set(days.map((d) => d.day));
  const active = (i: number) => set.has(addDays(today, -i));
  let activeDays30 = 0,
    streak = 0;
  for (let i = 0; i < 30; i++) if (active(i)) activeDays30++;
  // A run may still be going today: it counts from today, or from yesterday when today has nothing yet.
  const from = active(0) ? 0 : 1;
  for (let i = from; active(i); i++) streak++;
  // The longest run before the current one, in the same 120 days: the web cheers a new best (ADR 0373).
  let streakBest = 0;
  for (let i = from + streak + 1, run = 0; i < 120; i++) {
    run = active(i) ? run + 1 : 0;
    streakBest = Math.max(streakBest, run);
  }
  const [f] = await sql<
    { reviewed: number; due: number; open: number; done: number; minutes: number; monthly: boolean | null }[]
  >`select
    (select count(*)::int from pro_reviews where account_id = ${accountId} and reviewed_at > now() - interval '30 days') as reviewed,
    (select count(*)::int from pro_cards c where c.account_id = ${accountId} and c.due_at <= now()
      and not exists (select 1 from pro_decks d where d.id = c.deck_id and d.trashed_at is not null)) as due,
    (select count(*)::int from pro_goals where account_id = ${accountId} and done_at is null) as open,
    (select count(*)::int from pro_goals where account_id = ${accountId} and done_at is not null) as done,
    (select coalesce(sum(minutes), 0)::int from pro_study_blocks where account_id = ${accountId}) as minutes,
    (select monthly_email from pro_report_settings where account_id = ${accountId}) as monthly`;
  return {
    organisations: orgs,
    activeDays30,
    streak,
    streakBest,
    cardsReviewed30: f!.reviewed,
    cardsDue: f!.due,
    goalsOpen: f!.open,
    goalsDone: f!.done,
    plannedMinutesPerWeek: f!.minutes,
    monthlyEmail: f!.monthly ?? false,
  };
}

/** A person's study blocks with the zone each was planned in, for their calendar file. */
export const plannerBlocks = (sql: Sql, accountId: string) =>
  sql<Parameters<typeof plannerIcs>[0]>`select id, weekday, start_minute, minutes, title, customer_time_zone as zone
    from pro_study_blocks where account_id = ${accountId} order by weekday, start_minute`;

/**
 * The weekly study blocks as a calendar file: weekly recurring events with a reminder 10 minutes before. A block's
 * weekday and time are wall-clock times in the zone of the person who planned it, kept with it (ADR 0535, W8): the
 * events name that zone (`TZID`) and the file describes it (VTIMEZONE), so a change of time keeps the hour.
 */
export function plannerIcs(
  blocks: { id: string; weekday: number; startMinute: number; minutes: number; title: string; zone: string }[],
  at: Date = now(),
): string {
  const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
  const pad = (n: number) => String(n).padStart(2, "0");
  const esc = (t: string) => t.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
  const stamp = at
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
  const events = blocks.map((b) => {
    // The next date on that weekday in the block's zone, from today there.
    const day = addDays(localDay(b.zone, at), (b.weekday - localWeekday(b.zone, at) + 7) % 7).replaceAll("-", "");
    const start = `${day}T${pad(Math.floor(b.startMinute / 60))}${pad(b.startMinute % 60)}00`;
    return [
      "BEGIN:VEVENT",
      `UID:${b.id}@academy-planner`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${b.zone}:${start}`,
      `DURATION:PT${b.minutes}M`,
      `RRULE:FREQ=WEEKLY;BYDAY=${DAYS[b.weekday - 1]}`,
      `SUMMARY:${esc(b.title)}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${esc(b.title)}`,
      "TRIGGER:-PT10M",
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n");
  });
  const zones = [...new Set(blocks.map((b) => b.zone))].map((z) => vtimezone(z, at).join("\r\n"));
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Academy//Planner//EN",
    "CALSCALE:GREGORIAN",
    ...zones,
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
