/**
 * Calendar boundaries in a named zone (ADR 0535): local days, weeks, months, quarters and years as half-open ranges
 * of instants [start, next), the end of a local day, and months added in local time. Everything goes through
 * Intl.DateTimeFormat#formatToParts, as hr/sync/checks.ts does; Node's own zone and the database session's never count.
 *
 * Only this file knows how a wall-clock time becomes an instant (instantOf). Moving to Temporal later, once every
 * server's Node has it without a flag, changes this file alone.
 */

/** A wall-clock time: a calendar date and, by default, midnight. */
export interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
}

/** A calendar day, "YYYY-MM-DD". */
export type Day = string;

/** The periods a boundary cuts: a week starts on Monday (ISO 8601). */
export type PeriodKind = "day" | "week" | "month" | "quarter" | "year";

/** A period as a half-open range of instants, and its first day as the key of a date column. */
export interface Period {
  start: Date;
  next: Date;
  key: Day;
}

interface Wall {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string): Intl.DateTimeFormat {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formats.set(zone, f);
  }
  return f;
}

/** The wall clock of `at` in `zone`. */
function wallOf(at: Date, zone: string): Wall {
  const parts = format(zone).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)!.value);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

const HOUR = 3_600_000;
const DAY_MS = 24 * HOUR;
const wallMs = (w: Wall) => Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
/** How far `zone` is ahead of UTC at `at`, in milliseconds (seconds only; zones have no fractions of them). */
const offsetAt = (zone: string, at: number) => wallMs(wallOf(new Date(at), zone)) - Math.floor(at / 1000) * 1000;

/**
 * The instant a wall-clock time names in `zone`. A time the zone skips (the hour clocks go forward) means the
 * same distance after the skip; a time it passes twice (the hour clocks go back) means the first. This is what
 * Temporal calls "compatible".
 */
export function instantOf(zone: string, wall: LocalTime): Date {
  const local = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour ?? 0, wall.minute ?? 0);
  // The offsets before and after any change near this time: a zone changes at most once within a day.
  const before = offsetAt(zone, local - DAY_MS);
  const after = offsetAt(zone, local + DAY_MS);
  const fits = [local - before, local - after].filter((t) => wallMs(wallOf(new Date(t), zone)) === local);
  if (fits.length) return new Date(Math.min(...fits));
  return new Date(local - before);
}

/** The calendar day of `at` in `zone`. */
export function localDay(zone: string, at: Date): Day {
  const w = wallOf(at, zone);
  return dayOf(w.year, w.month, w.day);
}

/** The first instant of a calendar day in `zone` (later than midnight where the zone skips midnight). */
export function startOfLocalDay(zone: string, day: Day): Date {
  const [y, m, d] = partsOf(day);
  return instantOf(zone, { year: y, month: m, day: d });
}

/**
 * The instant a wall-clock time on a calendar day names in `zone`, such as 03:00 on 28 March in Paris. A time the
 * zone skips or passes twice is resolved as instantOf resolves it.
 */
export function localTimeOn(zone: string, day: Day, hour: number, minute = 0): Date {
  const [y, m, d] = partsOf(day);
  return instantOf(zone, { year: y, month: m, day: d, hour, minute });
}

/**
 * The end of a calendar day in `zone`: the first instant of the next day, an exclusive bound. A deadline "until
 * 15 March" is met by anything before endOfLocalDay(zone, "…-03-15").
 */
export function endOfLocalDay(zone: string, day: Day): Date {
  return startOfLocalDay(zone, addDays(day, 1));
}

/** The period of `kind` that holds `at` in `zone`. */
export function periodOf(kind: PeriodKind, zone: string, at: Date): Period {
  const [y, m, d] = partsOf(localDay(zone, at));
  let first: Day;
  let after: Day;
  if (kind === "day") {
    first = dayOf(y, m, d);
    after = addDays(first, 1);
  } else if (kind === "week") {
    first = addDays(dayOf(y, m, d), -((weekday(dayOf(y, m, d)) + 6) % 7));
    after = addDays(first, 7);
  } else {
    const months = kind === "month" ? 1 : kind === "quarter" ? 3 : 12;
    const firstMonth = kind === "month" ? m : kind === "quarter" ? m - ((m - 1) % 3) : 1;
    first = dayOf(y, firstMonth, 1);
    after = addMonths(first, months);
  }
  return { start: startOfLocalDay(zone, first), next: startOfLocalDay(zone, after), key: first };
}

/**
 * `n` months after `at`, at the same wall-clock time in `zone`; past the last day of a shorter month it is that
 * month's last day (31 January + 1 month = 28 or 29 February).
 */
export function addMonthsLocal(zone: string, at: Date, n: number): Date {
  const w = wallOf(at, zone);
  const [y, m, d] = partsOf(addMonths(dayOf(w.year, w.month, w.day), n));
  return instantOf(zone, { year: y, month: m, day: d, hour: w.hour, minute: w.minute });
}

/** `n` calendar days after `at`, at the same wall-clock time in `zone` (23 or 25 hours over a change of time). */
export function addDaysLocal(zone: string, at: Date, n: number): Date {
  const w = wallOf(at, zone);
  const [y, m, d] = partsOf(addDays(dayOf(w.year, w.month, w.day), n));
  return instantOf(zone, { year: y, month: m, day: d, hour: w.hour, minute: w.minute });
}

/** The day of the week of `at` in `zone`: 1 Monday … 7 Sunday (ISO 8601). */
export function localWeekday(zone: string, at: Date): number {
  return ((weekday(localDay(zone, at)) + 6) % 7) + 1;
}

// ── Calendar days without a zone ──────────────────────────────────────────────

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const dayOf = (y: number, m: number, d: number): Day => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
function partsOf(day: Day): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) throw new Error(`not a calendar day (YYYY-MM-DD): ${day}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}
/** 0 Sunday … 6 Saturday. */
const weekday = (day: Day) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** `n` days after a calendar day. */
export function addDays(day: Day, n: number): Day {
  const [y, m, d] = partsOf(day);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return dayOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** `n` months after a calendar day, on the last day of a shorter month. */
export function addMonths(day: Day, n: number): Day {
  const [y, m, d] = partsOf(day);
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return dayOf(year, month, Math.min(d, last));
}

/**
 * An instant as ISO 8601 with the offset of `zone` at that moment, "2026-12-02T14:00:00+01:00" (ADR 0535 addendum
 * Z6): unambiguous and readable in a CSV export for the person who exports it.
 */
export function isoInZone(at: Date, zone: string): string {
  const w = wallOf(at, zone);
  const minutes = Math.round(offsetAt(zone, at.getTime()) / 60_000);
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${String(w.year).padStart(4, "0")}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}:${pad(w.second)}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}
