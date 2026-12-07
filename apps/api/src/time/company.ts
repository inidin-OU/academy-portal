// Stage 3 of portal ADR 0535: what the company behind the platform issues or books (its invoices and their numbers,
// payout statements, commission months, seller and DAC7 quarters, DSA months) counts in the company's zone,
// COMPANY_TIME_ZONE (UTC), fixed in the code: neither an installation's platform zone nor a customer's
// moves it. A document's number and its date come from the same instant and the same zone (issueStamp), so an
// invoice issued at 23:30 on New Year's Eve in Paris (00:30 in UTC) carries the new year in both. The console
// keeps an exact copy of this file (the copy guard, portal ADR 0568).
import { addMonths, localDay, periodOf, startOfLocalDay, type Day, type Period, type PeriodKind } from "./calendar.js";
import { now } from "./clock.js";
import { zoneOf } from "./zones.js";

/** The company's period of `kind` that holds `at` (now by default), as a half-open range [start, next). */
export function companyPeriod(kind: PeriodKind, at: Date = now()): Period {
  return periodOf(kind, zoneOf("company"), at);
}

/** The company's calendar day of `at` (now by default), "YYYY-MM-DD". */
export function companyDay(at: Date = now()): Day {
  return localDay(zoneOf("company"), at);
}

/** The company's calendar year of `at` (now by default). */
export function companyYear(at: Date = now()): number {
  return Number(companyDay(at).slice(0, 4));
}

/** A month key, "YYYY-MM". */
export type MonthKey = string;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Checks that a company reporting period has the expected year-and-month format. */
export const isMonthKey = (key: string): key is MonthKey => MONTH.test(key);

/** The company's month of a key ("2027-03"): [start, next) in the company's zone, and its first day. */
export function companyMonth(key: MonthKey): Period {
  if (!isMonthKey(key)) throw new Error(`not a month (YYYY-MM): ${key}`);
  const first = `${key}-01`;
  const zone = zoneOf("company");
  return { start: startOfLocalDay(zone, first), next: startOfLocalDay(zone, addMonths(first, 1)), key: first };
}

/** The company's calendar year as a half-open range of instants. */
export function companyYearPeriod(year: number): Period {
  return companyPeriod("year", startOfLocalDay(zoneOf("company"), `${String(year).padStart(4, "0")}-07-01`));
}

/** The month key `n` months after a key. */
export const addMonthKeys = (key: MonthKey, n: number): MonthKey => addMonths(`${key}-01`, n).slice(0, 7);

/**
 * The instant, the zone and the year a document is issued with: the year of its number is the year of its printed
 * date. `zone` is the company's unless the issuer is someone else (an organisation's own invoices, ADR 0535 Z5 F1).
 */
export function issueStamp(
  zone: string = zoneOf("company"),
  at: Date = now(),
): { at: Date; zone: string; year: number } {
  return { at, zone, year: Number(localDay(zone, at).slice(0, 4)) };
}

/**
 * An instant as the company's wall clock with its zone, for a document that names a time ("2026-12-03 14:05
 * UTC (UTC+02:00)"): the reader sees which zone it counts in.
 */
export function companyDateTime(at: Date): string {
  const zone = zoneOf("company");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "longOffset",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const offset = part("timeZoneName").replace(/^GMT/, "UTC");
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")} ${zone} (${offset})`;
}

/**
 * A document's date with its zone named once ("2027-01-01 (UTC)"); a document from before Z5 (its zone
 * stored as UTC) prints as it did, the UTC day alone.
 */
export function documentDay(zone: string, at: Date): string {
  const day = localDay(zone, at);
  return zone === "UTC" ? day : `${day} (${zone})`;
}
