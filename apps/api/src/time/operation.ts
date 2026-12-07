import { localDay, localTimeOn, periodOf, type Day, type Period, type PeriodKind } from "./calendar.js";
import { now } from "./clock.js";
import { zoneOf } from "./zones.js";

/**
 * Stage 1 of ADR 0535: the boundaries of the platform's own processes (its clean-up and retention runs, its own
 * counters, caps and costs). They count in the platform zone, PLATFORM_TIME_ZONE, never in a customer's.
 */

/** The platform's own period of `kind` that holds `at` (now by default), as a half-open range [start, next). */
export function operationPeriod(kind: PeriodKind, at: Date = now()): Period {
  return periodOf(kind, zoneOf("operation"), at);
}

/** The platform's calendar day of `at` (now by default), "YYYY-MM-DD". */
export function operationDay(at: Date = now()): Day {
  return localDay(zoneOf("operation"), at);
}

/**
 * A daily run of the platform's own "once a day after hh:00": the platform's day of `at`, the instant the run
 * becomes due on it (03:00 Paris is 01:00Z in summer and 02:00Z in winter), and whether `at` is past it.
 */
export function operationDailyRun(hour: number, at: Date = now()): { day: Day; dueFrom: Date; due: boolean } {
  const zone = zoneOf("operation");
  const day = localDay(zone, at);
  const dueFrom = localTimeOn(zone, day, hour);
  return { day, dueFrom, due: at.getTime() >= dueFrom.getTime() };
}
