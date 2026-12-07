import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readPlatformState, restorePlatformState } from "./platform-state.js";

/**
 * The platform's settings go back after each test file as they were before it (worker-setup.ts,
 * platform-state.ts): the files of a worker share its database, and a file that saves the payout
 * settings, the tax rates or a platform setting must not leave them to the next one (ADR 0538).
 */

let sql: postgres.Sql;
const key = `platformStateTest${randomBytes(3).toString("hex")}`;

beforeAll(() => {
  sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  await sql`delete from platform_settings where key like ${`${key}%`}`;
  await sql.end({ timeout: 5 });
});

describe("the platform's settings between test files", () => {
  it("are put back as they were: the marketplace row whole, the settings and the tax rates", async () => {
    const before = await readPlatformState(sql);
    // As a file does that saves them the console's way.
    await sql`update platform_marketplace set hold_days = hold_days + 7, payout_interval = 'monthly',
      commission_bps = commission_bps + 1, klarna = '{stripe,viva}'::text[], issuer_name = 'Left behind'`;
    await sql`insert into platform_settings (key, value) values (${`${key}Left`}, '{"left": true}'::jsonb)`;
    await sql`delete from marketplace_tax_rates`;
    await sql`insert into marketplace_tax_rates (country, kind, rate_bps) values ('*', '*', 1234)`;

    expect((await restorePlatformState(sql, before)).sort()).toEqual(["marketplace", "settings", "taxRates"]);
    expect(await readPlatformState(sql)).toEqual(before);
  });

  it("are left alone when a file didn't change them", async () => {
    const before = await readPlatformState(sql);
    expect(await restorePlatformState(sql, before)).toEqual([]);
  });

  it("leave out a person who is gone by then, as the database's own rule does", async () => {
    const own = `${key}Gone`;
    const [person] = await sql<{ id: string }[]>`
      insert into accounts (email, name) values (${`${key.toLowerCase()}@example.com`}, 'Gone') returning id`;
    await sql`insert into platform_settings (key, value, updated_by) values (${own}, '1'::jsonb, ${person!.id})`;
    const before = await readPlatformState(sql);
    await sql`update platform_settings set value = '2'::jsonb where key = ${own}`;
    await sql`delete from accounts where id = ${person!.id}`;

    expect(await restorePlatformState(sql, before)).toEqual(["settings"]);
    const [row] = await sql<{ value: unknown; updatedBy: string | null }[]>`
      select value, updated_by as "updatedBy" from platform_settings where key = ${own}`;
    expect(row).toEqual({ value: 1, updatedBy: null });
  });
});
