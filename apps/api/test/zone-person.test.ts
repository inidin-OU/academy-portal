import { createPublicAiTestApp } from "./public-fixtures.js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admitPlatformAi, forgetAiDailyLimit, platformAiDayKey, premiumUntil } from "../src/auth/premium.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { sendMonthlyReports } from "../src/pro/report.js";
import { countOnPersonDay, memberDayStart, personDay, personPeriod } from "../src/time/person.js";
import { platformAccountSession, signup, type TestContext } from "./helpers.js";
import { atInstant } from "./time.js";

// Stage 2 of ADR 0535 for a person (bundle Z4b): their own day quotas count in their day, a deadline with a date
// alone ends at 24:00 in their zone, and their day never runs backwards nor begins twice when they change zone.
// Instants are written in UTC. Paris is +01:00 in winter, +02:00 in summer; New York −05:00/−04:00; Auckland
// +13:00 in its summer (from 26 September 2027), +12:00 in its winter; Kathmandu +05:45 all year; Kiritimati +14:00
// and Pago Pago −11:00 all year. The database session counts in the platform zone; the shaker runs it elsewhere.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicAiTestApp();
}, 60_000);
afterAll(() => ctx.close());

const iso = (d: Date) => d.toISOString();
const who = () => `a:${randomUUID()}`;

/** An account in `zone` (null: automatic, with no device zone either). */
async function account(zone: string | null): Promise<string> {
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, time_zone) values (${`p-${randomUUID()}@people.test`}, 'Pia', ${zone}) returning id`;
  return a!.id;
}

describe("a person's day", () => {
  it("is a different calendar day on either side of the date line at one instant", async () => {
    const at = new Date("2027-06-15T10:30:00Z");
    const { redis } = ctx.services;
    expect((await personDay(redis, who(), "Pacific/Kiritimati", at)).key).toBe("2027-06-16");
    expect((await personDay(redis, who(), "Pacific/Pago_Pago", at)).key).toBe("2027-06-14");
    // Kathmandu's day begins at 18:15Z.
    const k = await personDay(redis, who(), "Asia/Kathmandu", new Date("2027-06-15T18:15:00Z"));
    expect([k.key, iso(k.start)]).toEqual(["2027-06-16", "2027-06-15T18:15:00.000Z"]);
  });

  it("follows the changes of time of the person's zone", () => {
    // 25 hours in New York on 7 November 2027, 23 in Paris on 28 March 2027, 25 in Auckland on 4 April 2027.
    const ny = personPeriod("America/New_York", "day", new Date("2027-11-07T12:00:00Z"));
    expect([iso(ny.start), iso(ny.next)]).toEqual(["2027-11-07T04:00:00.000Z", "2027-11-08T05:00:00.000Z"]);
    const paris = personPeriod("Europe/Paris", "day", new Date("2027-03-28T12:00:00Z"));
    expect([iso(paris.start), iso(paris.next)]).toEqual(["2027-03-27T23:00:00.000Z", "2027-03-28T22:00:00.000Z"]);
    const auckland = personPeriod("Pacific/Auckland", "day", new Date("2027-04-03T20:00:00Z"));
    expect([iso(auckland.start), iso(auckland.next)]).toEqual(["2027-04-03T11:00:00.000Z", "2027-04-04T12:00:00.000Z"]);
  });

  it("never begins twice nor runs backwards when the person changes zone", async () => {
    const { redis } = ctx.services;
    const w = who();
    const counter = { key: `test:count:${w}`, by: 1 };
    // 2 December 2027, 19:00Z: 20:00 in Paris (the 2nd), 08:00 on the 3rd in Auckland.
    const evening = new Date("2027-12-02T19:00:00Z");
    expect((await countOnPersonDay(redis, w, "Europe/Paris", counter, evening)).total).toBe(1);
    expect((await countOnPersonDay(redis, w, "Europe/Paris", counter, evening)).total).toBe(2);
    // East to Auckland: the 3rd begins now, from the moment of the change; what was used belongs to the 2nd.
    const east = await countOnPersonDay(redis, w, "Pacific/Auckland", counter, evening);
    expect([east.key, iso(east.start), east.total]).toEqual(["2027-12-03", iso(evening), 1]);
    // Back west to Paris, still the 2nd there: the 3rd goes on, the 2nd does not come back.
    const back = await countOnPersonDay(redis, w, "Europe/Paris", counter, new Date("2027-12-02T21:00:00Z"));
    expect([back.key, back.total]).toEqual(["2027-12-03", 2]);
    // Paris's midnight (23:00Z) begins no new day: it is the 3rd there too, and that day runs already.
    const midnight = await personDay(redis, w, "Europe/Paris", new Date("2027-12-02T23:30:00Z"));
    expect([midnight.key, iso(midnight.start)]).toEqual(["2027-12-03", iso(evening)]);
    // The 4th begins at midnight in Paris, the person's zone now.
    const next = await countOnPersonDay(redis, w, "Europe/Paris", counter, new Date("2027-12-03T23:00:00Z"));
    expect([next.key, iso(next.start), next.total]).toEqual(["2027-12-04", "2027-12-03T23:00:00.000Z", 1]);
  });

  it("goes on longer when the person moves west, and begins at the new zone's midnight", async () => {
    const { redis } = ctx.services;
    const w = who();
    // 3 December 2027, 09:00Z: 22:00 in Auckland on the 3rd, 04:00 in New York on the 3rd.
    const first = await personDay(redis, w, "Pacific/Auckland", new Date("2027-12-03T09:00:00Z"));
    expect([first.key, iso(first.start)]).toEqual(["2027-12-03", "2027-12-02T11:00:00.000Z"]);
    // In New York the 3rd lasts until 05:00Z on the 4th: the same day, 42 hours long for this person.
    const later = await personDay(redis, w, "America/New_York", new Date("2027-12-04T04:59:00Z"));
    expect([later.key, iso(later.start)]).toEqual(["2027-12-03", "2027-12-02T11:00:00.000Z"]);
    const fourth = await personDay(redis, w, "America/New_York", new Date("2027-12-04T05:00:00Z"));
    expect([fourth.key, iso(fourth.start)]).toEqual(["2027-12-04", "2027-12-04T05:00:00.000Z"]);
  });

  it("gives a member's live allowance the start of their own day", async () => {
    const { sql, redis } = ctx.services;
    const s = await signup(ctx.app);
    await sql`update accounts set time_zone = 'Asia/Kathmandu'
      where id = (select account_id from users where id = ${s.user.id})`;
    const start = await memberDayStart(sql, redis, s.user.id, new Date("2027-06-15T20:00:00Z"));
    expect(iso(start)).toBe("2027-06-15T18:15:00.000Z");
  });
});

describe("a person's own deadlines and quotas", () => {
  it("runs Pro given by hand until 24:00 of its last day in the person's zone", async () => {
    const { sql } = ctx.services;
    const auckland = await account("Pacific/Auckland");
    const newYork = await account("America/New_York");
    for (const id of [auckland, newYork])
      // fixed clock: no code reads when the plan was set
      await sql`insert into platform_plans (account_id, until) values (${id}, '2027-11-30')`;
    // 30 November 2027, 11:00Z: 1 December in Auckland (00:00), still 06:00 on the 30th in New York.
    await atInstant("2027-11-30T11:00:00Z", async () => {
      expect((await premiumUntil(sql, auckland)).active).toBe(false);
      expect((await premiumUntil(sql, newYork)).active).toBe(true);
    });
    await atInstant("2027-11-30T10:59:00Z", async () => {
      expect((await premiumUntil(sql, auckland)).active).toBe(true);
    });
    // New York's 30th ends at 05:00Z on 1 December.
    await atInstant("2027-12-01T05:00:00Z", async () => {
      expect((await premiumUntil(sql, newYork)).active).toBe(false);
    });
  });

  it("counts the platform's AI requests on the person's day", async () => {
    const { sql, redis } = ctx.services;
    const learner = await platformAccountSession(ctx);
    const id = learner.user.id;
    await sql`update accounts set time_zone = 'Pacific/Auckland' where id = ${id}`;
    forgetAiDailyLimit();
    // 15 June 2027, 13:00Z: the 16th in Auckland (01:00), the 15th in Paris.
    await atInstant("2027-06-15T13:00:00Z", () => admitPlatformAi(sql, redis, id));
    expect(await redis.get(platformAiDayKey(id, "2027-06-16"))).toBe("1");
    expect(await redis.get(platformAiDayKey(id, "2027-06-15"))).toBeNull();
  });

  it("sends the Pro report once a month, in each person's month", async () => {
    const { sql } = ctx.services;
    const paris = await account("Europe/Paris");
    const auckland = await account("Pacific/Auckland");
    for (const id of [paris, auckland]) {
      // fixed clock: no code reads when the plan was set
      await sql`insert into platform_plans (account_id) values (${id})`;
      await sql`insert into pro_report_settings (account_id, monthly_email, last_sent_month) values (${id}, true, '2027-10-01')`;
    }
    const log = { error: () => undefined };
    const deps = { sql, mailer: ctx.services.mailer as MemoryMailer, config: ctx.config };
    // 31 October 2027, 15:00Z: November in Auckland since 11:00Z, still October in Paris.
    await atInstant("2027-10-31T15:00:00Z", async () => {
      expect(await sendMonthlyReports(deps, log, [paris, auckland])).toBe(1);
      expect(await sendMonthlyReports(deps, log, [paris, auckland])).toBe(0);
    });
    const months = await sql<{ accountId: string; month: string }[]>`
      select account_id, last_sent_month::text as month from pro_report_settings where account_id in ${sql([paris, auckland])}`;
    expect(Object.fromEntries(months.map((m) => [m.accountId, m.month]))).toEqual({
      [paris]: "2027-10-01",
      [auckland]: "2027-11-01",
    });
    // Paris's November begins at 23:00Z.
    await atInstant("2027-10-31T23:00:00Z", async () => {
      expect(await sendMonthlyReports(deps, log, [paris, auckland])).toBe(1);
    });
  });
});
