import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";
import { countRecipients } from "../src/compliance/dsa-recipients.js";
import { atInstant } from "./time.js";

/*
 * The monthly active recipients under Art. 24(3) DSA (ADR 0331): each account that signed in during a
 * month counts once in it, free learners included; the maintenance test accounts are left
 * out and counted apart; the country is the organisation's seat where known. The months are the company's
 * (Europe/Helsinki, ADR 0535). The test runs in 2031 and 2032, where nothing else of the test database signed in.
 */

let ctx: TestContext;
const sql = () => ctx.services.sql;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await sql()`delete from dsa_recipient_months where month >= '2031-01-01'`;
  await sql()`delete from dsa_active_recipients where month >= '2031-01-01'`;
  await ctx.close();
});

const accountOf = async (userId: string) =>
  (await sql()<{ accountId: string }[]>`select account_id from users where id = ${userId}`)[0]!.accountId;
const signedIn = (accountId: string, at: string) =>
  sql()`update accounts set last_sign_in_at = ${new Date(at)} where id = ${accountId}`;
const seat = (tenantId: string, country: string) => sql()`
  insert into organisation_profiles (tenant_id, seat_country) values (${tenantId}, ${country}) on conflict (tenant_id) do update set seat_country = excluded.seat_country`;
const month = async (m: string) =>
  (
    await sql()<{ recipients: number; outsideEu: number; unknown: number; excluded: number }[]>`
  select recipients, outside_eu, unknown, excluded from dsa_recipient_months where month = ${m}::date`
  )[0];

describe("the DSA's monthly active recipients (ADR 0331)", () => {
  it("counts each recipient once per month, and the country where known", async () => {
    const eu = await signup(ctx.app);
    const us = await signup(ctx.app);
    await seat(eu.user.tenantId, "DE");
    await seat(us.user.tenantId, "US");
    const euAccount = await accountOf(eu.user.id);
    await signedIn(euAccount, "2031-03-10T09:00:00Z");
    await signedIn(await accountOf(us.user.id), "2031-03-05T09:00:00Z");
    const learner = await platformAccountSession(ctx);
    await signedIn(learner.user.id, "2031-02-20T09:00:00Z");

    expect(await countRecipients(sql(), new Date("2031-03-15T12:00:00Z"))).toEqual({
      month: "2031-03-01",
      recipients: 2,
    });
    expect(await month("2031-03-01")).toEqual({ recipients: 2, outsideEu: 1, unknown: 0, excluded: 0 });
    // The free learner in February, with no known country.
    expect(await month("2031-02-01")).toEqual({ recipients: 1, outsideEu: 0, unknown: 1, excluded: 0 });
    // Counted again in the same month: nobody twice.
    await countRecipients(sql(), new Date("2031-03-20T12:00:00Z"));
    expect(await month("2031-03-01")).toEqual({ recipients: 2, outsideEu: 1, unknown: 0, excluded: 0 });

    // April: one of them signs in again. March keeps both; February's ids go, its numbers stay.
    await signedIn(euAccount, "2031-04-01T08:00:00Z");
    await countRecipients(sql(), new Date("2031-04-02T12:00:00Z"));
    expect(await month("2031-04-01")).toMatchObject({ recipients: 1 });
    expect(await month("2031-03-01")).toMatchObject({ recipients: 2 });
    expect(await month("2031-02-01")).toMatchObject({ recipients: 1 });
    expect(await sql()`select 1 from dsa_active_recipients where month = '2031-02-01'`).toHaveLength(0);
    expect(await sql()`select 1 from dsa_active_recipients where month = '2031-03-01'`).toHaveLength(2);
  });

  it("counts a recipient in the company's month (ADR 0535, stage 3)", async () => {
    const [a] = await sql()<{ id: string }[]>`
      insert into accounts (email, name, last_sign_in_at) values (${`dsa-${Date.now()}@z5.test`}, 'Dora', ${new Date("2032-03-31T21:30:00Z")})
      returning id`;
    try {
      // 00:30 on 1 April in Helsinki (summer time), 23:30 on 31 March in Paris.
      await atInstant("2032-04-02T12:00:00Z", () => countRecipients(sql()));
      expect(await month("2032-04-01")).toMatchObject({ recipients: 1 });
      expect(await month("2032-03-01")).toMatchObject({ recipients: 0 });
    } finally {
      await sql()`delete from accounts where id = ${a!.id}`;
    }
  });

  it("keeps the ids from the app's own role", async () => {
    const [grant] = await sql()<
      { select: boolean }[]
    >`select has_table_privilege('academy_app', 'dsa_active_recipients', 'select') as select`;
    expect(grant!.select).toBe(false);
  });
});
