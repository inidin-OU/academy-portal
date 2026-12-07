import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createSql, sessionTimeZone, type Sql } from "../src/db/client.js";
import {
  DEFAULT_PLATFORM_TIME_ZONE,
  canonicalZone,
  isIanaZone,
  nodeTimeZone,
  platformTimeZone,
  setProcessZone,
} from "../src/time/platform-zone.js";
import { checkClock, clockProblem, readClock } from "../src/time/start-check.js";
import { loadConfig } from "../src/config.js";
import { createTestApp, type TestContext } from "./helpers.js";

// The platform's clock is the application's own (ADR 0535): Node's zone and every database session's come
// from PLATFORM_TIME_ZONE, set by the application, never inherited from the machine.

/** The hour and minute of `at` in `zone`, from Intl alone (not from Node's own zone). */
function wallClock(at: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}
/** The hour and minute of `at` in Node's own zone, from the local getters. */
function localClock(at: Date): string {
  // fixed clock: a fixed instant, read in Node's own zone on purpose (that is what this test checks)
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

const SUMMER_NOON_UTC = new Date("2026-07-01T12:00:00Z");
const WINTER_NOON_UTC = new Date("2026-12-01T12:00:00Z");

describe("Node's zone", () => {
  const before = nodeTimeZone();
  afterEach(() => {
    setProcessZone(before);
  });

  it("is the platform zone in tests (or the shaker's TEST_TZ), whatever the machine says", () => {
    const want = process.env.TEST_TZ?.trim() || platformTimeZone();
    expect(canonicalZone(nodeTimeZone())).toBe(canonicalZone(want));
    expect(localClock(SUMMER_NOON_UTC)).toBe(wallClock(SUMMER_NOON_UTC, want));
    expect(localClock(WINTER_NOON_UTC)).toBe(wallClock(WINTER_NOON_UTC, want));
  });

  it("follows a zone set at runtime, also on Windows: the local getters count in it at once", () => {
    // Node's ICU may name a zone by an older spelling (Asia/Calcutta): compared as the same zone.
    expect(canonicalZone(setProcessZone("Asia/Kolkata"))).toBe(canonicalZone("Asia/Kolkata"));
    expect(localClock(SUMMER_NOON_UTC)).toBe("17:30");
    expect(canonicalZone(setProcessZone("America/Los_Angeles"))).toBe(canonicalZone("America/Los_Angeles"));
    expect(localClock(SUMMER_NOON_UTC)).toBe("05:00");
    expect(localClock(WINTER_NOON_UTC)).toBe("04:00");
    expect(canonicalZone(setProcessZone("Europe/Paris"))).toBe(canonicalZone("Europe/Paris"));
    expect(localClock(SUMMER_NOON_UTC)).toBe("14:00");
    expect(localClock(WINTER_NOON_UTC)).toBe("13:00");
  });
});

describe("PLATFORM_TIME_ZONE", () => {
  it("is Europe/Paris unless the installation chose another", () => {
    expect(DEFAULT_PLATFORM_TIME_ZONE).toBe("Europe/Paris");
    expect(platformTimeZone({})).toBe("Europe/Paris");
    expect(platformTimeZone({ PLATFORM_TIME_ZONE: " " })).toBe("Europe/Paris");
    expect(platformTimeZone({ PLATFORM_TIME_ZONE: "America/New_York" })).toBe("America/New_York");
    expect(() => loadConfig({ ...process.env, PLATFORM_TIME_ZONE: "Asia/Tokyo" })).not.toThrow();
  });

  it("takes IANA names only: no abbreviations, offsets or Etc/GMT zones", () => {
    for (const zone of ["Europe/Paris", "Europe/Helsinki", "UTC", "America/Argentina/Buenos_Aires", "Asia/Kathmandu"])
      expect(isIanaZone(zone), zone).toBe(true);
    for (const zone of ["CET", "EST", "Etc/GMT-1", "Etc/UTC", "+01:00", "GMT+1", "Europe/Atlantis", "", "europe/paris"])
      expect(isIanaZone(zone), zone).toBe(false);
    expect(() => platformTimeZone({ PLATFORM_TIME_ZONE: "CET" })).toThrow(/PLATFORM_TIME_ZONE=CET/);
  });
});

describe("the database sessions", () => {
  let sql: Sql;
  beforeAll(() => {
    sql = createSql(process.env.DATABASE_URL!, { max: 1 });
  });
  afterAll(async () => {
    await sql.end();
  });

  it("count in the platform zone, set when they connect", async () => {
    expect(sessionTimeZone({ NODE_ENV: "production", TEST_DB_TIME_ZONE: "Pacific/Auckland" })).toBe("Europe/Paris");
    expect(sessionTimeZone({ NODE_ENV: "production", PLATFORM_TIME_ZONE: "Asia/Tokyo" })).toBe("Asia/Tokyo");
    expect(sessionTimeZone({ NODE_ENV: "test", TEST_DB_TIME_ZONE: "Pacific/Auckland" })).toBe("Pacific/Auckland");
    const [row] = await sql<{ zone: string }[]>`select current_setting('TimeZone') as zone`;
    expect(canonicalZone(row!.zone)).toBe(canonicalZone(sessionTimeZone()));
  });

  it("take the zone a client is given, whatever the server's own setting", async () => {
    const tokyo = createSql(process.env.DATABASE_URL!, { max: 1, timeZone: "Asia/Tokyo" });
    try {
      const [row] = await tokyo<{ zone: string; hour: number }[]>`
        select current_setting('TimeZone') as zone,
               extract(hour from ${SUMMER_NOON_UTC}::timestamptz)::int as hour`;
      expect(row).toEqual({ zone: "Asia/Tokyo", hour: 21 });
    } finally {
      await tokyo.end();
    }
  });
});

describe("the start check", () => {
  it("lets the API start on a server whose settings are unchanged: no PLATFORM_TIME_ZONE, no TZ", async () => {
    // Nothing on the servers changes (the owner, ADR 0535): the API takes Europe/Paris by default and sets it
    // for Node (set-process-zone.ts, before any other module) and for its sessions (db/client.ts), whatever
    // the database server counts in (Paris in production, UTC in CI): the check compares what it set itself.
    const unchanged = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
    expect(platformTimeZone(unchanged)).toBe("Europe/Paris");
    expect(sessionTimeZone(unchanged)).toBe("Europe/Paris");
    const before = nodeTimeZone();
    const sql = createSql(process.env.DATABASE_URL!, { max: 1, timeZone: sessionTimeZone(unchanged) });
    try {
      setProcessZone(platformTimeZone(unchanged));
      const clock = await checkClock(sql, platformTimeZone(unchanged));
      expect(canonicalZone(clock.database)).toBe(canonicalZone("Europe/Paris"));
      expect(clockProblem(clock)).toBeNull();
    } finally {
      setProcessZone(before);
      await sql.end();
    }
  });

  it("passes when both clocks are the platform zone, also under another spelling", () => {
    expect(clockProblem({ platform: "Europe/Paris", database: "Europe/Paris", node: "Europe/Paris" })).toBeNull();
    expect(clockProblem({ platform: "Europe/Kyiv", database: "Europe/Kiev", node: "Europe/Kyiv" })).toBeNull();
  });

  it("stops the start when the database session or Node counts in another zone, and says which", () => {
    const db = clockProblem({ platform: "Europe/Paris", database: "Etc/UTC", node: "Europe/Paris" });
    expect(db).toContain("the database session counts in Etc/UTC");
    expect(db).not.toContain("Node counts");
    const node = clockProblem({ platform: "Europe/Paris", database: "Europe/Paris", node: "Europe/Berlin" });
    expect(node).toContain("Node counts in Europe/Berlin");
  });

  it("reads the clocks the API runs on and refuses a database session in another zone", async () => {
    const sql = createSql(process.env.DATABASE_URL!, { max: 1, timeZone: "Pacific/Auckland" });
    try {
      const clock = await readClock(sql, "Europe/Paris");
      expect(clock).toEqual({ platform: "Europe/Paris", database: "Pacific/Auckland", node: nodeTimeZone() });
      await expect(checkClock(sql, "Europe/Paris")).rejects.toThrow(/Pacific\/Auckland/);
    } finally {
      await sql.end();
    }
  });
});

describe("/readyz", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it("shows the platform zone, the database session's and Node's", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/readyz" });
    expect(res.statusCode).toBe(200);
    expect(res.json().timeZone).toEqual({
      platform: platformTimeZone(),
      database: sessionTimeZone(),
      node: nodeTimeZone(),
    });
  });
});
