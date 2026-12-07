import { vi } from "vitest";
import { localDay, localTimeOn } from "../src/time/calendar.js";
import { platformTimeZone } from "../src/time/platform-zone.js";

/**
 * Runs `fn` with the clock fixed at `iso` (only Date; timers keep running) and gives the real clock back
 * afterwards (ADR 0518, 0535). Together with databaseUrlInZone (helpers.ts) a test fixes both the instant and the
 * zone the database session counts in.
 */
export async function atInstant<T>(iso: string, fn: () => Promise<T> | T): Promise<T> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
  try {
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

/**
 * `at` moved to 12:00 of its day in `zone` (the platform's by default): mails that go out only in the daytime of the
 * person they reach (ADR 0535, stage 2) go out in a test that runs on the real clock at any hour.
 */
export function middayOf(at: Date, zone = platformTimeZone()): Date {
  return localTimeOn(zone, localDay(zone, at), 12);
}
