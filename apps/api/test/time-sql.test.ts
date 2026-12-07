import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSql, type Sql } from "../src/db/client.js";
import { periodOf } from "../src/time/calendar.js";
import { bucketSql, inPeriodSql, localDaySql, periodStartSql } from "../src/time/sql.js";
import { isKnownZone } from "../src/time/valid-zone.js";
import { SESSION_ZONES } from "./helpers.js";

// The SQL of the time module names its zone (ADR 0535): the same rows come out whatever zone the database
// session counts in (Paris in production, UTC in CI, Auckland in the zone shaker).

const AT = "2026-12-31T23:30:00Z"; // 00:30 on 1 January in Paris, 31 December in UTC, 12:30 on 1 January in Auckland

describe("the time module's SQL", () => {
  const sessions = new Map<string, Sql>();
  beforeAll(() => {
    for (const zone of SESSION_ZONES)
      sessions.set(zone, createSql(process.env.DATABASE_URL!, { max: 1, timeZone: zone }));
  });
  afterAll(async () => {
    for (const sql of sessions.values()) await sql.end();
  });

  it("cuts days and months in the zone it is given, not in the session's", async () => {
    for (const [session, sql] of sessions) {
      const [row] = await sql<{ parisDay: string; utcDay: string; parisMonth: string; aucklandMonth: string }[]>`
        select ${localDaySql(sql, "at", "Europe/Paris")}::text as paris_day,
               ${localDaySql(sql, "at", "UTC")}::text as utc_day,
               ${bucketSql(sql, "month", "at", "Europe/Paris")}::text as paris_month,
               ${bucketSql(sql, "month", "at", "Pacific/Auckland")}::text as auckland_month
        from (select ${AT}::timestamptz as at) x`;
      expect({ session, ...row }).toEqual({
        session,
        parisDay: "2027-01-01",
        utcDay: "2026-12-31",
        parisMonth: "2027-01-01",
        aucklandMonth: "2027-01-01",
      });
    }
  });

  it("starts the current period in the given zone and selects instants half open", async () => {
    const period = periodOf("month", "Europe/Paris", new Date(AT));
    for (const [session, sql] of sessions) {
      // now() is the database's own clock: the expectation is worked out from the same instant.
      const [row] = await sql<{ now: Date; start: Date }[]>`
        select now() as now, ${periodStartSql(sql, "month", "Europe/Paris")} as start`;
      expect({ session, start: row!.start }).toEqual({
        session,
        start: periodOf("month", "Europe/Paris", row!.now).start,
      });
      const inside = await sql<{ at: string }[]>`
        select at::text from (values (${period.start}::timestamptz), (${new Date(period.next.getTime() - 1)}::timestamptz), (${period.next}::timestamptz)) v(at)
        where ${inPeriodSql(sql, "at", period)}`;
      expect({ session, count: inside.length }).toEqual({ session, count: 2 });
    }
  });

  it("knows a zone only when Node and the database both know it as an IANA name", async () => {
    const sql = sessions.get("UTC")!;
    expect(await isKnownZone(sql, "Europe/Paris")).toBe(true);
    expect(await isKnownZone(sql, "America/Argentina/Buenos_Aires")).toBe(true);
    for (const name of ["CET", "EST", "Etc/GMT-1", "+01:00", "Mars/Olympus"])
      expect(await isKnownZone(sql, name)).toBe(false);
  });
});
