import type { Sql } from "../db/client.js";
import { canonicalZone, nodeTimeZone } from "./platform-zone.js";

/** The clocks the API runs on (ADR 0535): the setting, the database session's and Node's. /readyz shows them. */
export interface Clock {
  platform: string;
  database: string;
  node: string;
}

/** Reads the database session's zone and Node's next to the platform zone. */
export async function readClock(sql: Sql, platform: string): Promise<Clock> {
  const [row] = await sql<{ zone: string }[]>`select current_setting('TimeZone') as zone`;
  return { platform, database: row!.zone, node: nodeTimeZone() };
}

/**
 * Why the API must not start on this clock, or null. The application sets both zones itself (the database
 * session when it connects, Node's at the start), so a difference means something set them over (a TZ
 * another way, a database role with its own time zone, a zone the database doesn't know): a guard against
 * an accident, with what to look at.
 */
export function clockProblem(clock: Clock): string | null {
  const want = canonicalZone(clock.platform);
  const wrong = [
    canonicalZone(clock.database) !== want ? `the database session counts in ${clock.database}` : null,
    canonicalZone(clock.node) !== want ? `Node counts in ${clock.node}` : null,
  ].filter(Boolean);
  if (!wrong.length) return null;
  return (
    `the platform zone is ${clock.platform} (PLATFORM_TIME_ZONE), but ${wrong.join(" and ")}. ` +
    "The API sets both itself; look for a TZ or a time zone set on the database role or in the connection URL (ADR 0535)"
  );
}

/** Stops the start (throws) when the clocks differ; returns them otherwise. */
export async function checkClock(sql: Sql, platform: string): Promise<Clock> {
  const clock = await readClock(sql, platform);
  const problem = clockProblem(clock);
  if (problem) throw new Error(problem);
  return clock;
}
