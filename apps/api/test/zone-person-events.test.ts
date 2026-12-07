import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dataRequestNotice, type DataRequestRow } from "../src/modules/privacy-requests/mail.js";
import { day, declarationLines, moment, trialEndFor } from "../src/premium/texts.js";
import { personalAcademy } from "../src/commons/academy.js";
import { createSql } from "../src/db/client.js";
import { platformTimeZone } from "../src/time/platform-zone.js";
import { createTestApp, type TestContext } from "./helpers.js";

// A person's own contracts and requests keep the zone they were made in (ADR 0535, stage 2, bundle Z4b part 3a):
// the dates of their confirmations are named in it, and a trial ends at the end of a day there (F7). Instants are
// written in UTC; on 15 March 2027 Paris is +01:00, New York −04:00 (daylight time since 14 March), Auckland +13:00.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

/** An account with the zones given (null: none). */
async function account(zones: { chosen?: string; detected?: string } = {}): Promise<string> {
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, time_zone, detected_time_zone)
    values (${`e-${randomUUID()}@people.test`}, 'Ella', ${zones.chosen ?? null}, ${zones.detected ?? null}) returning id`;
  return a!.id;
}

describe("a person's own contract", () => {
  it("ends a trial at the end of a day of the person, the one after the withdrawal period", () => {
    // 15 March 2027, 23:30Z: still the 15th in New York (19:30), already the 16th in Auckland (12:30).
    const at = new Date("2027-03-15T23:30:00Z");
    const end = (zone: string) => new Date((trialEndFor(14, zone, at) + 1) * 1000).toISOString();
    expect(end("America/New_York")).toBe("2027-03-31T04:00:00.000Z");
    expect(end("Pacific/Auckland")).toBe("2027-03-31T11:00:00.000Z");
    // Paris over its change of time on 28 March: the 31st ends at 22:00Z.
    expect(end("Europe/Paris")).toBe("2027-03-31T22:00:00.000Z");
  });

  it("names its dates in the zone it keeps, and a moment with the zone's name", () => {
    const at = new Date("2027-03-15T23:30:00Z");
    expect(day(at, "en", "America/New_York")).toBe("March 15, 2027");
    expect(day(at, "en", "Pacific/Auckland")).toBe("March 16, 2027");
    expect(moment(at, "en", "Europe/Paris")).toContain("(Europe/Paris)");
    const lines = declarationLines("en", {
      kind: "cancel",
      extraordinary: false,
      name: "Ella",
      email: "ella@people.test",
      reason: "",
      receivedAt: at,
      zone: "Pacific/Auckland",
    });
    expect(lines).toContain("March 16, 2027");
    expect(lines).toContain("(Pacific/Auckland)");
  });

  it("keeps the person's zone with what they subscribe to and declare, on insert", async () => {
    const { sql } = ctx.services;
    const chosen = await account({ chosen: "Pacific/Auckland", detected: "Asia/Tokyo" });
    const device = await account({ detected: "America/New_York" });
    const none = await account();
    const zones = [];
    for (const id of [chosen, device, none]) {
      const [s] = await sql<{ zone: string }[]>`
        insert into premium_subscriptions (account_id, interval, amount_cents, currency, terms_url, terms_accepted_at)
        values (${id}, 'month', 990, 'eur', 'https://academy.test/terms', now()) returning customer_time_zone as zone`;
      const [t] = await sql<{ zone: string }[]>`
        insert into premium_terminations (kind, contract, reference, name, email, account_id, extraordinary, reason, outcome, needs_review)
        values ('cancel', 'premium', '', 'Ella', 'ella@people.test', ${id}, false, '', 'cancelled', false)
        returning customer_time_zone as zone`;
      zones.push([s!.zone, t!.zone]);
    }
    expect(zones).toEqual([
      ["Pacific/Auckland", "Pacific/Auckland"],
      ["America/New_York", "America/New_York"],
      // No zone at all: the installation's platform zone (migration 0550).
      [platformTimeZone(), platformTimeZone()],
    ]);
    // A later change of the person's zone does not move it.
    await sql`update accounts set time_zone = 'Asia/Kathmandu' where id = ${chosen}`;
    const [kept] = await sql<{ zone: string }[]>`
      select customer_time_zone as zone from premium_subscriptions where account_id = ${chosen}`;
    expect(kept!.zone).toBe("Pacific/Auckland");
  });
});

describe("a person without any zone", () => {
  it("gets the installation's platform zone, not a fixed one (self-hosting, migration 0550)", async () => {
    const id = await account();
    // An installation whose platform zone is Chicago: the API names it to every session it opens.
    const before = process.env.PLATFORM_TIME_ZONE;
    process.env.PLATFORM_TIME_ZONE = "America/Chicago";
    const chicago = createSql(ctx.config.databaseUrl, { max: 1 });
    if (before === undefined) delete process.env.PLATFORM_TIME_ZONE;
    else process.env.PLATFORM_TIME_ZONE = before;
    try {
      const [s] = await chicago<{ zone: string }[]>`
        insert into premium_subscriptions (account_id, interval, amount_cents, currency, terms_url, terms_accepted_at)
        values (${id}, 'month', 990, 'eur', 'https://academy.test/terms', now()) returning customer_time_zone as zone`;
      expect(s!.zone).toBe("America/Chicago");
    } finally {
      await chicago.end();
    }
    // A session that doesn't name one (psql, the console) keeps the column's default.
    const [d] = await ctx.services.sql<{ zone: string }[]>`
      select column_default as zone from information_schema.columns
      where table_name = 'premium_subscriptions' and column_name = 'customer_time_zone'`;
    expect(d!.zone).toContain("Europe/Paris");
  });

  it("takes the setting only when the database knows it as a zone: empty or unknown leave the column's default", async () => {
    // A connection may send any text as academy.platform_time_zone; the trigger checks it against pg_timezone_names.
    for (const setting of ["Not/A_Zone", "", "Europe/Paris; drop table accounts"]) {
      const id = await account();
      const raw = postgres(ctx.config.databaseUrl, { max: 1, connection: { "academy.platform_time_zone": setting } });
      try {
        const [s] = await raw<{ zone: string }[]>`
          insert into premium_subscriptions (account_id, interval, amount_cents, currency, terms_url, terms_accepted_at)
          values (${id}, 'month', 990, 'eur', 'https://academy.test/terms', now()) returning customer_time_zone as zone`;
        expect({ setting, zone: s!.zone }).toEqual({ setting, zone: "Europe/Paris" });
      } finally {
        await raw.end();
      }
    }
  });

  it("makes the platform's own organisation in the platform zone, written out", async () => {
    const { tenantId } = await personalAcademy(ctx.services.sql, ctx.config.cell);
    const [row] = await ctx.services.sql<
      { zone: string }[]
    >`select time_zone as zone from tenants where id = ${tenantId}`;
    expect(row!.zone).toBe(platformTimeZone());
  });
});

describe("a data request", () => {
  it("names the answer's deadline in the requesting person's zone", () => {
    const request: DataRequestRow = {
      id: randomUUID(),
      name: "Ella",
      email: "ella@people.test",
      kind: "access",
      details: "",
      gpc: false,
      // Confirmed on 1 March 2027 at 23:30Z: still the 1st in New York, the 2nd in Auckland.
      createdAt: new Date("2027-03-01T23:30:00Z"),
      confirmedAt: new Date("2027-03-01T23:30:00Z"),
      accounts: 1,
      accountId: null,
      customerTimeZone: "Pacific/Auckland",
    };
    const text = (zone: string) =>
      dataRequestNotice({ ...request, customerTimeZone: zone }, "team@academy.test", "https://academy.test").text;
    expect(text("Pacific/Auckland")).toContain("Answer by 2027-04-01 (Pacific/Auckland;");
    expect(text("America/New_York")).toContain("Answer by 2027-03-31 (America/New_York;");
  });
});
