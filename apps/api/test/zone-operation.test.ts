import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSql, type Sql } from "../src/db/client.js";
import { forgetAiDailyLimit, platformAiSpentToday } from "../src/auth/premium.js";
import { spentThisMonth } from "../src/ai/spent.js";
import { searchSpent } from "../src/commons/search.js";
import { erasureLogCutoff } from "../src/compliance/erasure-log.js";
import { hostMoveOf } from "../src/config-host-move.js";
import { retentionDue } from "../src/retention/engine.js";
import { claimRetentionDay } from "../src/retention/platform.js";
import { operationDailyRun, operationDay, operationPeriod } from "../src/time/operation.js";
import { SESSION_ZONES, createTestApp, databaseUrlInZone, signup, type TestContext } from "./helpers.js";
import { atInstant } from "./time.js";

// Stage 1 of ADR 0535 (bundle Z3): the platform's own processes count in the platform zone, Europe/Paris here.
// Every instant is written out in UTC. Over the changes of time of 2027: on 28 March Paris goes from +01:00 to
// +02:00 at 01:00Z, so its day starts at 23:00Z the evening before and 03:00 is 01:00Z; on 31 October it goes back
// at 01:00Z, the day is 25 hours long, 03:00 is 02:00Z and November starts at 23:00Z on 31 October. The database
// session counts in Paris, Auckland and UTC: none of it may change what the platform counts.

const iso = (d: Date) => d.toISOString();

describe("the platform's own periods (pure)", () => {
  it.each([
    ["2027-03-27T22:59:59Z", "2027-03-27"],
    ["2027-03-27T23:00:00Z", "2027-03-28"],
    ["2027-03-28T21:59:59Z", "2027-03-28"],
    ["2027-03-28T22:00:00Z", "2027-03-29"],
    ["2027-10-30T21:59:59Z", "2027-10-30"],
    ["2027-10-30T22:00:00Z", "2027-10-31"],
    ["2027-10-31T22:59:59Z", "2027-10-31"],
    ["2027-10-31T23:00:00Z", "2027-11-01"],
  ])("the platform's day of %s is %s", (at, day) => {
    expect(operationDay(new Date(at))).toBe(day);
  });

  it("cuts its day and month at midnight in Paris, a day 23 or 25 hours long over a change", () => {
    const spring = operationPeriod("day", new Date("2027-03-28T12:00:00Z"));
    expect([iso(spring.start), iso(spring.next), spring.key]).toEqual([
      "2027-03-27T23:00:00.000Z",
      "2027-03-28T22:00:00.000Z",
      "2027-03-28",
    ]);
    const autumn = operationPeriod("day", new Date("2027-10-31T12:00:00Z"));
    expect([iso(autumn.start), iso(autumn.next)]).toEqual(["2027-10-30T22:00:00.000Z", "2027-10-31T23:00:00.000Z"]);
    expect(operationPeriod("month", new Date("2027-10-31T22:59:59Z")).key).toBe("2027-10-01");
    const november = operationPeriod("month", new Date("2027-10-31T23:00:00Z"));
    expect([november.key, iso(november.start), iso(november.next)]).toEqual([
      "2027-11-01",
      "2027-10-31T23:00:00.000Z",
      "2027-11-30T23:00:00.000Z",
    ]);
  });

  it("takes the platform's clock from now() when no instant is given", async () => {
    await atInstant("2027-03-27T23:30:00Z", () => {
      expect(operationDay()).toBe("2027-03-28");
      expect(operationPeriod("month").key).toBe("2027-03-01");
    });
  });

  it("follows PLATFORM_TIME_ZONE: an installation in New York starts its day at 05:00Z in winter", () => {
    const before = process.env.PLATFORM_TIME_ZONE;
    process.env.PLATFORM_TIME_ZONE = "America/New_York";
    try {
      expect(operationDay(new Date("2027-01-15T04:59:59Z"))).toBe("2027-01-14");
      expect(operationDay(new Date("2027-01-15T05:00:00Z"))).toBe("2027-01-15");
    } finally {
      if (before === undefined) delete process.env.PLATFORM_TIME_ZONE;
      else process.env.PLATFORM_TIME_ZONE = before;
    }
  });
});

describe("the daily runs after 03:00", () => {
  it.each([
    // at, the platform's day, due
    ["2027-03-28T00:59:59Z", "2027-03-28", false],
    ["2027-03-28T01:00:00Z", "2027-03-28", true],
    ["2027-10-31T01:30:00Z", "2027-10-31", false], // 02:30 the second time (CET)
    ["2027-10-31T01:59:59Z", "2027-10-31", false],
    ["2027-10-31T02:00:00Z", "2027-10-31", true],
    ["2027-12-02T01:59:59Z", "2027-12-02", false],
    ["2027-12-02T02:00:00Z", "2027-12-02", true],
  ] as const)("at %s the run of %s is due: %s", (at, day, due) => {
    const run = operationDailyRun(3, new Date(at));
    expect({ day: run.day, due: run.due }).toEqual({ day, due });
  });

  it("runs an organisation's retention once per platform day, after 03:00 there", () => {
    const at = new Date("2027-03-28T01:00:00Z");
    expect(retentionDue(null, new Date("2027-03-28T00:59:59Z"))).toBe(false);
    expect(retentionDue(null, at)).toBe(true);
    // Ran yesterday evening in UTC, but already on the platform's 28 March (23:30Z = 00:30 Paris): not again.
    expect(retentionDue(new Date("2027-03-27T23:30:00Z"), at)).toBe(false);
    // Ran on the platform's 27 March: due again.
    expect(retentionDue(new Date("2027-03-27T22:30:00Z"), at)).toBe(true);
  });
});

describe("the platform's own deadlines", () => {
  it("keeps the erasure log for 13 months of the platform's calendar", () => {
    // 15:00 Paris (CEST) on 30 March 2027, 13 months back: 30 February 2026 does not exist, so 15:00 (CET) on 28 February.
    expect(iso(erasureLogCutoff(new Date("2027-03-30T13:00:00Z")))).toBe("2026-02-28T14:00:00.000Z");
  });

  it("starts and ends a move of the host names at midnight in the platform zone", () => {
    const move = hostMoveOf({
      PUBLIC_API_URL: "https://api.new.test",
      LEGACY_API_URL: "https://api.old.test",
      HOSTS_MOVED_AT: "2027-01-15",
      PLATFORM_TIME_ZONE: "Europe/Paris",
    })!;
    // Three months later the clocks have gone forward: the transition ends at 00:00 CEST.
    expect([iso(move.movedAt), iso(move.transitionEnds)]).toEqual([
      "2027-01-14T23:00:00.000Z",
      "2027-04-14T22:00:00.000Z",
    ]);
  });
});

describe("in every zone the database session counts in", () => {
  let ctx: TestContext;
  let tenantId: string;
  const sessions: Sql[] = [];
  const inZone = (zone: string) => {
    const sql = createSql(databaseUrlInZone(ctx.config.databaseUrl, zone), { max: 1 });
    sessions.push(sql);
    return sql;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    const owner = await signup(ctx.app);
    tenantId = owner.user.tenantId;
  }, 60_000);
  afterAll(async () => {
    await Promise.all(sessions.map((s) => s.end()));
    await ctx.close();
  });

  it("counts the platform AI's cost today from midnight to midnight in Paris", async () => {
    const sql = ctx.services.sql;
    const provider = `platform:z3-${randomUUID().slice(0, 8)}`;
    // Before, on and after the platform's 28 March 2027 (23:00Z the evening before to 22:00Z).
    const rows = [
      ["2027-03-27T22:59:00Z", 1],
      ["2027-03-27T23:00:00Z", 2],
      ["2027-03-28T21:59:00Z", 4],
      ["2027-03-28T22:00:00Z", 8],
    ] as const;
    for (const [at, eur] of rows)
      await sql`insert into ai_usage (tenant_id, feature, provider, model, cost_eur, created_at)
        values (${tenantId}, 'companion', ${provider}, 'z3', ${eur}, ${at})`;
    try {
      for (const zone of SESSION_ZONES) {
        forgetAiDailyLimit();
        const spent = await atInstant("2027-03-28T12:00:00Z", () => platformAiSpentToday(inZone(zone)));
        expect({ zone, spent }).toEqual({ zone, spent: 6 });
      }
    } finally {
      await sql`delete from ai_usage where provider = ${provider}`;
      forgetAiDailyLimit();
    }
  });

  it("counts a platform provider's and a search account's month in Paris", async () => {
    const sql = ctx.services.sql;
    const connection = randomUUID();
    const [search] = await sql<{ id: string }[]>`
      insert into search_connections (vendor, name, api_key) values ('brave', ${`z3 ${connection.slice(0, 8)}`}, 'sealed') returning id`;
    // October and November 2027 in Paris: November starts at 23:00Z on 31 October.
    for (const [at, eur] of [
      ["2027-10-31T22:59:00Z", 1],
      ["2027-10-31T23:00:00Z", 2],
      ["2027-11-15T12:00:00Z", 4],
    ] as const) {
      await sql`insert into ai_usage (tenant_id, feature, provider, model, cost_eur, connection_id, created_at)
        values (${tenantId}, 'companion', 'platform:z3', 'z3', ${eur}, ${connection}, ${at})`;
      await sql`insert into search_usage (connection_id, queries, cost_eur, created_at) values (${search!.id}, 1, ${eur}, ${at})`;
    }
    try {
      for (const zone of SESSION_ZONES) {
        const z = inZone(zone);
        const ai = await atInstant("2027-11-20T12:00:00Z", () =>
          z.begin((tx) => spentThisMonth(tx, [connection], null)),
        );
        const found = await atInstant("2027-11-20T12:00:00Z", () => searchSpent(z));
        expect({ zone, ai: ai.get(connection), search: found.get(search!.id) }).toEqual({
          zone,
          ai: 6,
          search: { queries: 2, eur: 6 },
        });
      }
    } finally {
      await sql`delete from ai_usage where connection_id = ${connection}`;
      await sql`delete from search_usage where connection_id = ${search!.id}`;
      await sql`delete from search_connections where id = ${search!.id}`;
    }
  });

  it("takes the platform's day for its retention run once, after 03:00 Paris", async () => {
    const sql = ctx.services.sql;
    const days = ["2027-03-28", "2027-10-31"];
    await sql`delete from platform_retention_runs where day = any(${days}::date[])`;
    try {
      for (const zone of SESSION_ZONES) {
        const z = inZone(zone);
        expect({ zone, run: await claimRetentionDay(z, new Date("2027-03-28T00:59:59Z")) }).toEqual({
          zone,
          run: null,
        });
        expect({ zone, run: await claimRetentionDay(z, new Date("2027-10-31T01:59:59Z")) }).toEqual({
          zone,
          run: null,
        });
        const spring = await claimRetentionDay(z, new Date("2027-03-28T01:00:00Z"));
        const autumn = await claimRetentionDay(z, new Date("2027-10-31T02:00:00Z"));
        // Another worker a little later finds the day taken.
        const again = await claimRetentionDay(z, new Date("2027-10-31T22:59:00Z"));
        const taken = await sql<{ day: string }[]>`
          select day::text as day from platform_retention_runs where day = any(${days}::date[]) order by day`;
        expect({ zone, spring: !!spring, autumn: !!autumn, again, taken: taken.map((t) => t.day) }).toEqual({
          zone,
          spring: true,
          autumn: true,
          again: null,
          taken: days,
        });
        await sql`delete from platform_retention_runs where day = any(${days}::date[])`;
      }
    } finally {
      await sql`delete from platform_retention_runs where day = any(${days}::date[])`;
    }
  });
});
