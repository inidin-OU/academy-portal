import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spentThisMonth } from "../src/ai/spent.js";
import { withTenant } from "../src/db/client.js";
import { knowledgeUsage, takeFileRead } from "../src/knowledge/limits.js";
import { sweepBetaPlanEnds } from "../src/billing/beta-plans.js";
import { effectivePlan, labMinutes, noteLabPlaces, organisationUsage, planMonth } from "../src/billing/plans.js";
import { sweepPlanUsage } from "../src/billing/usage.js";
import { labPoolStats } from "../src/labs/stats.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { nextReportRun, reportDay, reportSlot } from "../src/modules/teams/report-subscriptions.js";
import { mondayMorningSql, nextTenantDay, tenantDay, tenantDaySql, tenantPeriod } from "../src/time/customer.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";
import { insertSwitch, switchStart } from "../src/modules/organisation/switch-dates.js";
import { atInstant } from "./time.js";

// Stage 2 of ADR 0535 for an organisation (bundle Z4a): it buys the plan, so its plan month, the end of a plan it was
// given and its lab month count in its own zone. Three organisations at the same instants, written out in UTC:
// - Paris: +02:00 in summer, +01:00 from 01:00Z on 31 October 2027; November begins at 23:00Z on 31 October.
// - New York: −04:00 until 06:00Z on 7 November 2027; on 31 October at 23:00Z it is still 19:00 on 31 October.
// - Auckland: +13:00 (daylight time since 26 September 2027); November begins at 11:00Z on 31 October.
// The database session counts in the platform zone here; the shaker runs it in Auckland too: no result may change.

let ctx: TestContext;
const orgs: Record<"paris" | "newYork" | "auckland", { tenant: string; owner: string; email: string }> = {} as never;
beforeAll(async () => {
  ctx = await createTestApp();
  const { sql } = ctx.services;
  for (const [key, zone] of [
    ["paris", "Europe/Paris"],
    ["newYork", "America/New_York"],
    ["auckland", "Pacific/Auckland"],
  ] as const) {
    const s = await signup(ctx.app);
    await sql`update tenants set time_zone = ${zone} where id = ${s.user.tenantId}`;
    orgs[key] = { tenant: s.user.tenantId, owner: s.user.id, email: s.user.email };
  }
}, 60_000);
afterAll(() => ctx.close());

const iso = (d: Date) => d.toISOString();

describe("an organisation's own periods", () => {
  it("cut its day and month at midnight in its own zone", async () => {
    const { sql } = ctx.services;
    const before = new Date("2027-10-31T22:59:59Z");
    const after = new Date("2027-10-31T23:00:00Z");
    const months = async (at: Date) => ({
      paris: (await planMonth(sql, orgs.paris.tenant, at)).key,
      newYork: (await planMonth(sql, orgs.newYork.tenant, at)).key,
      auckland: (await planMonth(sql, orgs.auckland.tenant, at)).key,
    });
    expect(await months(before)).toEqual({ paris: "2027-10-01", newYork: "2027-10-01", auckland: "2027-11-01" });
    expect(await months(after)).toEqual({ paris: "2027-11-01", newYork: "2027-10-01", auckland: "2027-11-01" });

    const november = await planMonth(sql, orgs.auckland.tenant, after);
    expect([november.zone, iso(november.start), iso(november.next)]).toEqual([
      "Pacific/Auckland",
      "2027-10-31T11:00:00.000Z",
      "2027-11-30T11:00:00.000Z",
    ]);
    const october = await planMonth(sql, orgs.newYork.tenant, after);
    // New York's October ends at 04:00Z on 1 November: daylight time still runs until 7 November.
    expect([iso(october.start), iso(october.next)]).toEqual(["2027-10-01T04:00:00.000Z", "2027-11-01T04:00:00.000Z"]);

    // A day 25 hours long in New York on 7 November 2027, and the same instant on two days.
    const day = await tenantPeriod(sql, orgs.newYork.tenant, "day", new Date("2027-11-07T12:00:00Z"));
    expect([iso(day.start), iso(day.next)]).toEqual(["2027-11-07T04:00:00.000Z", "2027-11-08T05:00:00.000Z"]);
    expect((await tenantDay(sql, orgs.auckland.tenant, new Date("2027-11-07T12:00:00Z"))).day).toBe("2027-11-08");
  });

  it("move the running month once when the organisation changes its zone", async () => {
    const { sql } = ctx.services;
    const s = await signup(ctx.app);
    const at = new Date("2027-10-31T15:00:00Z");
    expect((await planMonth(sql, s.user.tenantId, at)).key).toBe("2027-10-01");
    await sql`update tenants set time_zone = 'Pacific/Auckland' where id = ${s.user.tenantId}`;
    expect((await planMonth(sql, s.user.tenantId, at)).key).toBe("2027-11-01");
  });
});

describe("the plan month", () => {
  it("counts the lab's minutes, the usage row and its label in the organisation's month", async () => {
    const { sql } = ctx.services;
    for (const key of ["paris", "auckland"] as const) {
      const { tenant, owner } = orgs[key];
      // In the past: labMinutes ends a session at the database's clock at the latest.
      const month = await planMonth(sql, tenant, new Date("2025-11-15T12:00:00Z"));
      const [p] = await sql<{ id: string }[]>`insert into lab_projects (tenant_id, owner_id, title, language, files)
        values (${tenant}, ${owner}, 'Month', 'php', '{}') returning id`;
      // Half an hour before the organisation's November and half an hour into it.
      const [from, to] = [new Date(month.start.getTime() - 1_800_000), new Date(month.start.getTime() + 1_800_000)];
      await sql`insert into lab_sessions (tenant_id, project_id, user_id, image, spec, status, ready_at, stopped_at, started_at, last_active_at)
        values (${tenant}, ${p!.id}, ${owner}, 'img', ${sql.json({ places: 1 })}, 'stopped', ${from}, ${to}, ${from}, ${to})`;
      expect({ key, minutes: await labMinutes(sql, tenant, month.start, month.next) }).toEqual({ key, minutes: 30 });
    }

    // On 31 October at 12:00Z Auckland is in November already, Paris not yet.
    await atInstant("2027-10-31T12:00:00Z", async () => {
      const paris = await organisationUsage(sql, orgs.paris.tenant);
      const auckland = await organisationUsage(sql, orgs.auckland.tenant);
      expect([paris.month, paris.timeZone]).toEqual(["2027-10", "Europe/Paris"]);
      expect([auckland.month, auckland.timeZone]).toEqual(["2027-11", "Pacific/Auckland"]);

      await noteLabPlaces(sql, orgs.auckland.tenant);
      const mails = ctx.services.mailer as MemoryMailer;
      await sweepPlanUsage({ sql, mailer: mails, webUrl: "https://academy.example.test" }, { error: () => {} }, [
        orgs.paris.tenant,
        orgs.auckland.tenant,
      ]);
      const rows = await sql<{ tenantId: string; month: string }[]>`
        select tenant_id, month::text as month from organisation_usage
        where tenant_id in (${orgs.paris.tenant}, ${orgs.auckland.tenant}) order by month`;
      expect(rows).toEqual([
        { tenantId: orgs.paris.tenant, month: "2027-10-01" },
        { tenantId: orgs.auckland.tenant, month: "2027-11-01" },
      ]);

      const pool = await labPoolStats(sql, { pool: null, tenant: orgs.auckland.tenant });
      expect(pool.month).toBe("2027-11");
      expect((await labPoolStats(sql, { pool: null, tenant: orgs.paris.tenant })).month).toBe("2027-10");
    });
  });

  it("holds a plan given until a day to the end of that day in the organisation's zone", async () => {
    const { sql } = ctx.services;
    for (const { tenant } of Object.values(orgs))
      // fixed clock: no code reads when the plan was set
      await sql`insert into organisation_plans (tenant_id, plan, until) values (${tenant}, 'business', '2027-10-31')
        on conflict (tenant_id) do update set plan = excluded.plan, until = excluded.until, beta = false`;
    const plans = async () => ({
      paris: (await effectivePlan(sql, orgs.paris.tenant)).key,
      newYork: (await effectivePlan(sql, orgs.newYork.tenant)).key,
      auckland: (await effectivePlan(sql, orgs.auckland.tenant)).key,
    });
    // 31 October 23:59 in Auckland, 12:59 in Paris.
    expect(await atInstant("2027-10-31T10:59:00Z", plans)).toEqual({
      paris: "business",
      newYork: "business",
      auckland: "business",
    });
    expect(await atInstant("2027-10-31T11:00:00Z", plans)).toEqual({
      paris: "business",
      newYork: "business",
      auckland: "free",
    });
    // Midnight in Paris; New York still has five hours of 31 October.
    expect(await atInstant("2027-10-31T23:00:00Z", plans)).toEqual({
      paris: "free",
      newYork: "business",
      auckland: "free",
    });
    expect(await atInstant("2027-11-01T04:00:00Z", plans)).toEqual({
      paris: "free",
      newYork: "free",
      auckland: "free",
    });
    await sql`delete from organisation_plans where tenant_id in ${sql(Object.values(orgs).map((o) => o.tenant))}`;
  });

  it("announces a beta plan's end on the organisation's day, and finds none that ended there", async () => {
    const { sql } = ctx.services;
    for (const { tenant } of [orgs.newYork, orgs.auckland])
      // fixed clock: no code reads when the plan was set
      await sql`insert into organisation_plans (tenant_id, plan, until, beta) values (${tenant}, 'business', '2027-10-31', true)
        on conflict (tenant_id) do update set plan = excluded.plan, until = excluded.until, beta = true,
          end_announced_for = null, end_reminded_for = null`;
    // 1 November 02:00Z: 22:00 on 31 October in New York (the plan's last day), 15:00 on 1 November in Auckland.
    await sweepBetaPlanEnds(
      { sql, mailer: ctx.services.mailer, webUrl: "https://academy.example.test" },
      { error: () => {} },
      new Date("2027-11-01T02:00:00Z"),
    );
    const marks = await sql<{ tenantId: string; announced: string | null }[]>`
      select tenant_id, end_announced_for::text as announced from organisation_plans
      where tenant_id in (${orgs.newYork.tenant}, ${orgs.auckland.tenant})`;
    expect(Object.fromEntries(marks.map((m) => [m.tenantId, m.announced]))).toEqual({
      [orgs.newYork.tenant]: "2027-10-31",
      [orgs.auckland.tenant]: null,
    });
    await sql`delete from organisation_plans where tenant_id in (${orgs.newYork.tenant}, ${orgs.auckland.tenant})`;
  });
});

describe("an organisation's AI day and month, and its files read per day", () => {
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: { code?: string }) => e.code ?? String(e),
    );

  it("admits AI work against the budget of the organisation's own day", async () => {
    const { sql, ai } = ctx.services;
    // 10:59Z on 31 October is 23:59 in Auckland and 06:59 in New York; 11:00Z is the first minute of 1 November in
    // Auckland. At 12:00Z Auckland's day began at 11:00Z, New York's at 04:00Z.
    for (const { tenant } of [orgs.auckland, orgs.newYork]) {
      await sql`update tenants set ai_daily_budget_eur = 5 where id = ${tenant}`;
      await sql`insert into ai_usage (tenant_id, feature, provider, model, cost_eur, created_at) values
        (${tenant}, 'mentor', 'z4a', 'z4a', 6, '2027-10-31T10:59:00Z'), (${tenant}, 'mentor', 'z4a', 'z4a', 1, '2027-10-31T11:00:00Z')`;
    }
    try {
      const admitted = await atInstant("2027-10-31T12:00:00Z", async () => ({
        auckland: await refusal(ai.admitTenant(orgs.auckland.tenant)),
        newYork: await refusal(ai.admitTenant(orgs.newYork.tenant)),
      }));
      expect(admitted).toEqual({ auckland: null, newYork: "budget_exhausted" });
    } finally {
      for (const { tenant } of [orgs.auckland, orgs.newYork]) {
        await sql`delete from ai_usage where tenant_id = ${tenant} and provider = 'z4a'`;
        await sql`update tenants set ai_daily_budget_eur = null where id = ${tenant}`;
      }
    }
  });

  it("counts an organisation's AI connection in its own month, whatever the session's zone", async () => {
    const { sql } = ctx.services;
    const connection = randomUUID();
    // Auckland's November begins at 11:00Z on 31 October.
    for (const [at, eur] of [
      ["2027-10-31T10:59:00Z", 1],
      ["2027-10-31T11:00:00Z", 2],
    ] as const)
      await sql`insert into ai_usage (tenant_id, feature, provider, model, cost_eur, connection_id, created_at)
        values (${orgs.auckland.tenant}, 'mentor', 'z4a', 'z4a', ${eur}, ${connection}, ${at})`;
    try {
      for (const zone of ["Europe/Paris", "America/New_York", "Pacific/Auckland", "UTC"]) {
        const spent = await atInstant("2027-11-15T12:00:00Z", () =>
          sql.begin(async (tx) => {
            await tx`select set_config('TimeZone', ${zone}, true)`;
            return spentThisMonth(tx, [connection], orgs.auckland.tenant);
          }),
        );
        expect({ zone, eur: spent.get(connection) }).toEqual({ zone, eur: 2 });
      }
    } finally {
      await sql`delete from ai_usage where connection_id = ${connection}`;
    }
  });

  it("counts files read on the organisation's day, and waits for its next day when the budget is used", async () => {
    const { sql } = ctx.services;
    await atInstant("2027-10-31T12:00:00Z", async () => {
      for (const { tenant } of [orgs.auckland, orgs.newYork])
        await withTenant(sql, { tenantId: tenant }, async (tx) => {
          expect(await takeFileRead(tx, tenant, 10)).toBe(true);
          expect((await knowledgeUsage(tx)).fileReadsToday).toBe(1);
        });
      const days = await sql<{ tenantId: string; day: string }[]>`
        select tenant_id, day::text as day from knowledge_file_reads where tenant_id in (${orgs.auckland.tenant}, ${orgs.newYork.tenant})`;
      expect(Object.fromEntries(days.map((d) => [d.tenantId, d.day]))).toEqual({
        [orgs.auckland.tenant]: "2027-11-01",
        [orgs.newYork.tenant]: "2027-10-31",
      });
      // Auckland's 2 November begins at 11:00Z on 1 November; New York's 1 November at 04:00Z.
      expect(iso(await nextTenantDay(sql, orgs.auckland.tenant))).toBe("2027-11-01T11:05:00.000Z");
      expect(iso(await nextTenantDay(sql, orgs.newYork.tenant, 0))).toBe("2027-11-01T04:00:00.000Z");
      // In SQL: the organisation given, the transaction's own, and the platform's day when there is none.
      const at = new Date("2027-10-31T12:00:00Z");
      const [given] = await sql<{ day: string }[]>`select ${tenantDaySql(sql, orgs.auckland.tenant, at)}::text as day`;
      const own = await withTenant(
        sql,
        { tenantId: orgs.newYork.tenant },
        (tx) => tx<{ day: string }[]>`select ${tenantDaySql(tx, null, at)}::text as day`,
      );
      const [none] = await sql<{ day: string }[]>`select ${tenantDaySql(sql, null, at)}::text as day`;
      expect([given!.day, own[0]!.day, none!.day]).toEqual(["2027-11-01", "2027-10-31", "2027-10-31"]);
    });
  });
});

describe("an organisation's weeks, reports and requests", () => {
  it("sends reports at 08:00 for each recipient in their own zone, the earliest first", () => {
    // Friday 5 November 2027. Tokyo is +09:00; New York −05:00 since 7 November.
    const at = new Date("2027-11-05T12:00:00Z");
    const zones = ["America/New_York", "Asia/Tokyo"];
    const weekly = nextReportRun("weekly", at, zones);
    expect(iso(weekly)).toBe("2027-11-07T23:00:00.000Z");
    expect(reportDay("weekly", weekly, zones)).toBe("2027-11-08");
    expect(iso(reportSlot("2027-11-08", "America/New_York"))).toBe("2027-11-08T13:00:00.000Z");
    expect(iso(nextReportRun("monthly", at, ["Asia/Tokyo"]))).toBe("2027-11-30T23:00:00.000Z");
    // A run set to another instant (from before, or by hand) is for the report day whose slots came before it.
    expect(reportDay("weekly", new Date("2027-11-10T12:00:00Z"), zones)).toBe("2027-11-08");
    expect(reportDay("weekly", new Date("2027-11-08T08:00:00Z"), ["Europe/Paris"])).toBe("2027-11-08");
    expect(reportDay("weekly", new Date("2027-11-08T06:30:00Z"), ["Europe/Paris"])).toBe("2027-11-01");
  });

  it("finds an organisation's Monday morning in its own zone", async () => {
    const { sql } = ctx.services;
    const monday = async (at: string) =>
      Object.fromEntries(
        (
          await sql<{ id: string; yes: boolean }[]>`
          select t.id, ${mondayMorningSql(sql, "t.id", new Date(at))} as yes from tenants t where t.id in ${sql(
            Object.values(orgs).map((o) => o.tenant),
          )}`
        ).map((r) => [r.id, r.yes]),
      );
    // Sunday 7 November 2027, 20:00Z: Monday 09:00 in Auckland, Sunday 21:00 in Paris, 15:00 in New York.
    expect(await monday("2027-11-07T20:00:00Z")).toEqual({
      [orgs.auckland.tenant]: true,
      [orgs.paris.tenant]: false,
      [orgs.newYork.tenant]: false,
    });
    // Monday 8 November, 07:30Z: 08:30 in Paris, 02:30 in New York, Monday 20:30 in Auckland.
    expect(await monday("2027-11-08T07:30:00Z")).toEqual({
      [orgs.auckland.tenant]: true,
      [orgs.paris.tenant]: true,
      [orgs.newYork.tenant]: false,
    });
  });

  it("keeps the organisation's zone on its orders of add-ons", async () => {
    const { sql } = ctx.services;
    const [addon] = await sql<{ key: string }[]>`select key from organisation_addons limit 1`;
    const [order] = await sql<{ zone: string }[]>`
      insert into organisation_addon_orders (tenant_id, addon, quantity, currency, status)
      values (${orgs.auckland.tenant}, ${addon!.key}, 1, 'eur', 'requested') returning customer_time_zone as zone`;
    expect(order!.zone).toBe("Pacific/Auckland");
    await sql`delete from organisation_addon_orders where tenant_id = ${orgs.auckland.tenant}`;
  });

  it("starts a switch of provider at midnight in the organisation's zone, its days never short of the table's", async () => {
    const { sql } = ctx.services;
    // New York leaves daylight time on 7 November 2027, Paris on 31 October: a switch from 1 November in New York.
    const s = await signup(ctx.app);
    await sql`update tenants set time_zone = 'America/New_York' where id = ${s.user.tenantId}`;
    await atInstant("2027-10-20T15:00:00Z", async () => {
      const { at, zone } = await switchStart(sql, s.user.tenantId, "2027-11-01");
      await withTenant(sql, { tenantId: s.user.tenantId }, (tx) =>
        insertSwitch(tx, { tenantId: s.user.tenantId, userId: s.user.id, at, zone }),
      );
      // Beyond two months of the organisation's today: refused.
      await expect(switchStart(sql, s.user.tenantId, "2027-12-21")).rejects.toMatchObject({
        code: "switch_date_invalid",
      });
    });
    const [row] = await sql<{ switchAt: Date; transitionUntil: Date; retrieveUntil: Date; zone: string }[]>`
      select switch_at, transition_until, retrieve_until, customer_time_zone as zone
      from organisation_switch_requests where tenant_id = ${s.user.tenantId}`;
    expect([iso(row!.switchAt), iso(row!.transitionUntil), iso(row!.retrieveUntil), row!.zone]).toEqual([
      "2027-11-01T04:00:00.000Z",
      "2027-12-01T05:00:00.000Z",
      "2027-12-31T05:00:00.000Z",
      "America/New_York",
    ]);
  });
});
