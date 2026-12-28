// Retention periods for the platform's data (ADR 0324): the plan and inactive free accounts. Accounting records and
// the AI usage, tickets and declarations are in platform-retention-records.test.ts; fixtures in platform-retention-fixtures.ts.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPlatformRetention } from "../src/retention/platform.js";
import { operationDailyRun } from "../src/time/operation.js";
import { platformTimeZone } from "../src/time/platform-zone.js";
import {
  catalogLearner,
  createTestApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { months, retentionFixtures } from "./platform-retention-fixtures.js";

/**
 * The plan in the database, the daily sweep per kind before and after its period, inactive free accounts
 * mailed and then erased (and kept by signing in), organisations' accounts untouched.
 */
let ctx: TestContext;
const { sql, deps, run, idleAccount, exists, notice, mails } = retentionFixtures(() => ctx);

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx.close();
});

describe("the plan", () => {
  it("has a row per kind, the accounting records never under seven years", async () => {
    const plan = await sql()<
      { kind: string; periodMonths: number | null; doneBy: string }[]
    >`select kind, period_months, done_by from platform_retention_plan order by position`;
    expect(plan.map((p) => p.kind)).toEqual([
      "inactive_accounts",
      "accounting_records",
      "server_logs",
      "ai_usage",
      "companion_conversations",
      "support_tickets",
      "declarations",
      "backups",
      "account_erasure",
    ]);
    expect(plan.find((p) => p.kind === "accounting_records")).toMatchObject({ periodMonths: 84, doneBy: "sweep" });
    await expect(
      sql()`update platform_retention_plan set period_months = 60 where kind = 'accounting_records'`,
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("runs once per day when scheduled, and keeps counts and what is due next", async () => {
    await sql()`delete from platform_retention_runs`;
    const first = await runPlatformRetention(deps());
    const second = await runPlatformRetention(deps());
    const runs = await sql()<
      {
        day: Date | null;
        counts: Record<string, number>;
        forecast: Record<string, { dueNow: number; nextAt: string | null }>;
        failed: string[];
        finishedAt: Date | null;
      }[]
    >`
      select day, counts, forecast, failed, finished_at from platform_retention_runs`;
    // Due after 03:00 of the platform's day, in the platform zone (ADR 0535, stage 1): asked of the code's own rule,
    // right after the run, never of the UTC hour (between 03:00 Paris and 03:00Z the two differ).
    // fixed clock: read right after the run, as the run reads it
    const after3 = operationDailyRun(3).due;
    expect(runs).toHaveLength(after3 ? 1 : 0);
    expect(first === null).toBe(!after3);
    expect(second).toBeNull();
    const manual = await run();
    // ai_outages: the console's log of total AI outages, swept with the AI records (ADR 0547); ops_events: the
    // kinds of errors reduced to their counts (ADR 0667); mail_log: the lines of the mail log past 30 days (ADR 0668).
    expect(Object.keys(manual!).sort()).toEqual([
      "accounting_records",
      "ai_outages",
      "ai_usage",
      "declarations",
      "inactive_accounts",
      "inactive_accounts_notified",
      "mail_log",
      "ops_events",
      "support_tickets",
    ]);
    const [last] = await sql()<
      { day: Date | null; forecast: Record<string, object>; failed: string[]; finishedAt: Date | null }[]
    >`
      select day, forecast, failed, finished_at from platform_retention_runs order by started_at desc limit 1`;
    expect(last!.day).toBeNull();
    expect(last!.failed).toEqual([]);
    expect(last!.finishedAt).not.toBeNull();
    expect(Object.keys(last!.forecast).sort()).toEqual([
      "accounting_records",
      "ai_usage",
      "declarations",
      "inactive_accounts",
      "support_tickets",
    ]);
    expect(last!.forecast.inactive_accounts).toEqual(
      expect.objectContaining({
        dueNow: expect.any(Number),
        within30Days: expect.any(Number),
        notified: expect.any(Number),
      }),
    );
  });
});

describe("inactive free accounts", () => {
  it("mails 30 days before, then erases; once only", async () => {
    const idle = await idleAccount(months(23.5), { locale: "de" });
    await run();
    const n = await notice(idle.id);
    expect(n).toBeDefined();
    expect(Math.round((n!.eraseAfter.getTime() - Date.now()) / 86_400_000)).toBeGreaterThanOrEqual(29);
    const told = mails(idle.email, /wird am .* gelöscht/);
    expect(told).toHaveLength(1);
    expect(told[0]!.text).toContain("Einmal anmelden genügt");
    // The next day: no second email, not erased before its date.
    await run();
    expect(mails(idle.email, /wird am/)).toHaveLength(1);
    expect(await exists(idle.id)).toBe(true);
    // Its date has come: 24 months without signing in, 30 days after the email.
    await sql()`update accounts set created_at = ${months(24.5)}, last_sign_in_at = ${months(24.5)} where id = ${idle.id}`;
    await sql()`update account_inactivity_notices set notified_at = now() - interval '31 days', erase_after = now() - interval '1 minute' where account_id = ${idle.id}`;
    await run();
    expect(await exists(idle.id)).toBe(false);
    expect(mails(idle.email, /wurde gelöscht/)).toHaveLength(1);
    const [log] = await sql()<{ kind: string }[]>`select kind from erasure_log where account_id = ${idle.id}`;
    expect(log!.kind).toBe("account");
  }, 60_000);

  it("erases the memberships of a catalog learner and tells the organisation", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const email = `catalog-${randomBytes(4).toString("hex")}@learners.test`;
    const learner = await catalogLearner(ctx, owner.slug, { email, name: "Cato Log" });
    const [{ accountId }] = (await sql()`select account_id from users where id = ${learner.user.id}`) as unknown as [
      { accountId: string },
    ];
    await sql()`update accounts set created_at = ${months(30)}, last_sign_in_at = ${months(25)} where id = ${accountId}`;
    await sql()`update users set last_sign_in_at = ${months(25)} where account_id = ${accountId}`;
    await sql()`insert into account_inactivity_notices (account_id, notified_at, erase_after) values (${accountId}, now() - interval '31 days', now() - interval '1 minute')`;
    await run();
    expect(await exists(accountId)).toBe(false);
    const [member] = await sql()<
      { name: string; erasedAt: Date | null }[]
    >`select name, erased_at from users where id = ${learner.user.id}`;
    expect(member!.erasedAt).not.toBeNull();
    const [ticket] = await sql()<{ subject: string }[]>`
      select t.subject from support_tickets t join person_rights_notices n on n.ticket_id = t.id where n.user_id = ${learner.user.id}`;
    expect(ticket!.subject).toMatch(/24 months without sign-in/);
  }, 60_000);

  it("starts again when the person signs in; the 24 months then count from there", async () => {
    const email = `back-${randomBytes(4).toString("hex")}@learners.test`;
    await platformAccountSession(ctx, { email });
    const [a] = await sql()<
      { id: string }[]
    >`update accounts set created_at = ${months(30)}, last_sign_in_at = ${months(23.5)} where email = ${email} and tenant_id is null returning id`;
    await run();
    expect(await notice(a!.id)).toBeDefined();
    await sql()`update account_inactivity_notices set notified_at = now() - interval '2 days' where account_id = ${a!.id}`;
    // Signing in after the email takes it back.
    await platformAccountSession(ctx, { email });
    await sql()`update account_inactivity_notices set erase_after = now() - interval '1 minute' where account_id = ${a!.id}`;
    await run();
    expect(await exists(a!.id)).toBe(true);
    expect(await notice(a!.id)).toBeUndefined();
  }, 60_000);

  it("leaves organisations' accounts, Pro, restricted and recently used accounts alone", async () => {
    const org = await signup(ctx.app);
    const orgAccount = await idleAccount(months(30), { tenantId: org.user.tenantId });

    const pro = await idleAccount(months(30));
    await sql()`insert into premium_subscriptions (account_id, interval, amount_cents, currency, status, terms_url, terms_accepted_at, period_end)
      values (${pro.id}, 'year', 9900, 'eur', 'active', 'https://example.test/terms', now(), now() + interval '3 months')`;
    const restricted = await idleAccount(months(30));
    await sql()`insert into person_rights (account_id, restricted_at, restriction_ground, restriction_purposes) values (${restricted.id}, now(), 'legal_claims', ${["ai"]})`;
    const recent = await idleAccount(months(12));
    await run();
    for (const a of [orgAccount.id, pro.id, restricted.id, recent.id]) {
      expect(await notice(a), a).toBeUndefined();
      expect(await exists(a)).toBe(true);
    }
    expect(mails(orgAccount.email, /deleted/)).toEqual([]);
  }, 60_000);

  it("leaves Pro the platform gave by hand alone while it runs, and counts it again once it ended", async () => {
    const gifted = await idleAccount(months(30));
    await sql()`insert into platform_plans (account_id, until) values (${gifted.id}, null)`;
    const giftedUntil = await idleAccount(months(30));
    // Days of the person, in their zone: the platform's here, as they have none of their own (ADR 0535, stage 2).
    const personDay = sql()`(now() at time zone ${platformTimeZone()})::date`;
    await sql()`insert into platform_plans (account_id, until) values (${giftedUntil.id}, ${personDay} + 10)`;
    const ended = await idleAccount(months(30));
    await sql()`insert into platform_plans (account_id, until) values (${ended.id}, ${personDay} - 1)`;
    await run();
    for (const a of [gifted.id, giftedUntil.id]) {
      expect(await notice(a), a).toBeUndefined();
      expect(await exists(a)).toBe(true);
    }
    expect(await notice(ended.id)).toBeDefined();
  }, 60_000);
});
