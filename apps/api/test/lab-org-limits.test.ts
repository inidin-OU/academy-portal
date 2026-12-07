import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { OrganisationUsage } from "@academy/contracts";
import { assertLabSessionFits, noteLabPlaces, organisationUsage, planMonth } from "../src/billing/plans.js";
import { sweepPlanUsage } from "../src/billing/usage.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import {
  addUser,
  bearer,
  createTestApp,
  platformJobRunner,
  runPlatformJob,
  signup,
  type TestContext,
} from "./helpers.js";

/** Lab limits per organisation (ADR 0201): places, hours and storage in the plan; the lab in organisations kept to courses. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string }) => e.code ?? String(e),
  );

describe("lab limits per organisation", () => {
  it("refuse a new session beyond the plan's places, hours or storage, count the use and warn at 80 % and 100 %", async () => {
    const { sql } = ctx.services;
    const owner = await signup(ctx.app);
    const tenant = owner.user.tenantId;
    const [before] = await sql<
      { quotas: Record<string, number>; published: boolean }[]
    >`select quotas, published from pricing_plans where key = 'enterprise'`;
    try {
      // Until the plan is published nothing is refused.
      // fixed clock: this test runs on the real clock, and no code reads when the plan was set
      await sql`insert into organisation_plans (tenant_id, plan) values (${tenant}, 'enterprise')`;
      await sql`update pricing_plans set published = false where key = 'enterprise'`;
      const [p] = await sql<
        { id: string }[]
      >`insert into lab_projects (tenant_id, owner_id, title, language, files) values (${tenant}, ${owner.user.id}, 'Site', 'php', '{}') returning id`;
      await sql`insert into lab_sessions (tenant_id, project_id, user_id, image, spec, status, ready_at, started_at, last_active_at) values
        (${tenant}, ${p!.id}, ${owner.user.id}, 'img', ${sql.json({ places: 2 })}, 'running', now() - interval '90 minutes',
         now() - interval '90 minutes', now())`;
      expect(await refusal(assertLabSessionFits(sql, tenant, 1))).toBeNull();

      await sql`update pricing_plans set published = true, quotas = quotas || ${sql.json({ labPlaces: 2, labStorageGb: 1 })} where key = 'enterprise'`;
      expect(await refusal(assertLabSessionFits(sql, tenant, 1))).toBe("plan_quota_lab_places");
      // No hours from the plan (ADR 0215): 90 minutes this month refuse nothing.
      await sql`update pricing_plans set quotas = quotas || ${sql.json({ labPlaces: 3 })} where key = 'enterprise'`;
      expect(await refusal(assertLabSessionFits(sql, tenant, 1))).toBeNull();
      await sql`insert into lab_project_states (tenant_id, project_id, kind, bytes, storage_key, wrapped_key, iv, tag)
        values (${tenant}, ${p!.id}, 'latest', ${1024 ** 3}, 'lab-states/x', '\\x00', '\\x00', '\\x00')`;
      expect(await refusal(assertLabSessionFits(sql, tenant, 1))).toBe("plan_quota_lab_storage");

      // The plan page shows the month's lab use; the peak of places is kept.
      const usage: OrganisationUsage = await organisationUsage(sql, tenant);
      // Ninety minutes, or what of them lies in the organisation's plan month as labMinutes counts it (ADR 0535),
      // from the database's clock that set ready_at: in a month's first hour and a half the rest
      // belongs to the last one (ADR 0518).
      const month = await planMonth(sql, tenant);
      const [{ inMonth }] = (await sql`
        select least(90, extract(epoch from now() - ${month.start}::timestamptz) / 60)::int as "inMonth"`) as unknown as [
        { inMonth: number },
      ];
      expect(usage.labMinutes).toBeGreaterThanOrEqual(inMonth - 1);
      expect(usage.labBytes).toBeGreaterThanOrEqual(1024 ** 3);
      expect(usage.labPeakPlaces).toBe(2);
      const view = (
        await ctx.app.inject({ method: "GET", url: "/v1/admin/plan", headers: bearer(owner.token) })
      ).json();
      expect(view.quotas).toMatchObject({ labPlaces: 3, labStorageGb: 1 });
      expect(view.usage).toMatchObject({ labPeakPlaces: 2 });

      // The administrators hear about it: places at 2 of 3 is 67 %, storage full is 100 %.
      const mails = ctx.services.mailer as MemoryMailer,
        sentBefore = mails.sent.length;
      await sweepPlanUsage({ sql, mailer: mails, webUrl: "https://academy.example.test" }, { error: () => {} }, [
        tenant,
      ]);
      const alerts = await sql<
        { metric: string; level: number }[]
      >`select metric, level from organisation_usage_alerts where tenant_id = ${tenant} order by metric`;
      expect(alerts).toEqual([{ metric: "labStorageGb", level: 100 }]);
      expect(mails.sent.slice(sentBefore).filter((m) => m.to === owner.user.email)).toHaveLength(1);
      const [kept] = await sql<
        { labPeakPlaces: number; labMinutes: number }[]
      >`select lab_peak_places, lab_minutes from organisation_usage where tenant_id = ${tenant}`;
      expect(kept).toMatchObject({ labPeakPlaces: 2 });
      expect(kept!.labMinutes).toBeGreaterThanOrEqual(89);
    } finally {
      await sql`update pricing_plans set quotas = ${sql.json(before!.quotas)}, published = ${before!.published} where key = 'enterprise'`;
    }
  });

  it("find the month's lab peak again in whatever time zone the database session runs", async () => {
    const { sql } = ctx.services;
    const owner = await signup(ctx.app);
    const tenant = owner.user.tenantId;
    const [p] = await sql<
      { id: string }[]
    >`insert into lab_projects (tenant_id, owner_id, title, language, files) values (${tenant}, ${owner.user.id}, 'Peak', 'php', '{}') returning id`;
    // fixed clock: made before the clock is fixed; the peak counts running sessions, not their times
    const [s] = await sql<
      { id: string }[]
    >`insert into lab_sessions (tenant_id, project_id, user_id, image, spec, status, ready_at)
      values (${tenant}, ${p!.id}, ${owner.user.id}, 'img', ${sql.json({ places: 2 })}, 'running', now()) returning id`;
    // Half past midnight UTC on the 1st: in Paris (production) half past one, in New York still the
    // last day of November. A Date passed for the date column `month` was turned into a date, or
    // compared with one, in the session's zone: in Paris the month's row was never found again, in
    // New York the peak went into November.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T00:30:00Z"));
    try {
      for (const zone of ["Europe/Paris", "America/New_York", "Pacific/Auckland", "UTC"]) {
        await sql.begin(async (tx) => {
          await tx`select set_config('TimeZone', ${zone}, true)`;
          await tx`delete from organisation_usage where tenant_id = ${tenant}`;
          await tx`update lab_sessions set status = 'running' where id = ${s!.id}`;
          await noteLabPlaces(tx, tenant);
          // The session has ended: the plan page must show the peak kept earlier in the month.
          await tx`update lab_sessions set status = 'stopped' where id = ${s!.id}`;
          const usage = await organisationUsage(tx, tenant);
          expect({ zone, peak: usage.labPeakPlaces, month: usage.month }).toEqual({ zone, peak: 2, month: "2026-12" });
          const rows = await tx<
            { month: string }[]
          >`select month::text as month from organisation_usage where tenant_id = ${tenant}`;
          expect({ zone, months: rows.map((r) => r.month) }).toEqual({ zone, months: ["2026-12-01"] });
        });
      }
      // The organisation counts in Paris: half past one on 1 December.
      expect((await planMonth(sql, tenant)).key).toBe("2026-12-01");
    } finally {
      vi.useRealTimers();
    }
  });

  it("delete the old own projects of organisation accounts only when the operations team confirms it", async () => {
    const { sql } = ctx.services;
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const tenant = owner.user.tenantId;
    const old = async (who: { user: { id: string } }, extra: Record<string, unknown> = {}) => {
      const [p] = await sql<
        { id: string }[]
      >`insert into lab_projects ${sql({ tenant_id: tenant, owner_id: who.user.id, title: "Old", language: "python", files: sql.json({ "main.py": "print(1)\n" }), created_at: new Date("2026-01-01"), ...extra } as never)} returning id`;
      return p!.id;
    };
    const mine = await old(owner),
      theirs = await old(learner);
    // A task copy and an environment test stay; so does an own project made since, by the teaching staff.
    const klass = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/classes",
        headers: bearer(owner.token),
        payload: { name: "Lab" },
      })
    ).json().class;
    const task = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/classes/${klass.id}/lab-tasks`,
        headers: bearer(owner.token),
        payload: { title: "Echo", language: "python" },
      })
    ).json().task;
    const copy = await old(learner, { task_id: task.id });
    const fresh = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/lab-projects",
        headers: bearer(owner.token),
        payload: { title: "New", language: "web" },
      })
    ).json().project.id as string;

    // The admin console asks for it as a platform job; the confirmation must be given.
    const jobs = platformJobRunner(ctx);
    expect(await runPlatformJob(ctx, jobs, "lab_own_projects_delete", { confirm: "yes" })).toMatchObject({
      status: "failed",
      error: "validation_failed",
    });
    expect(await sql`select 1 from lab_projects where id = ${mine}`).toHaveLength(1);
    const done = await runPlatformJob(ctx, jobs, "lab_own_projects_delete", { confirm: true });
    expect(done.status, done.errorDetail ?? "").toBe("done");
    expect(done.result!.deleted).toBeGreaterThanOrEqual(2);
    const left = (await sql<{ id: string }[]>`select id from lab_projects where tenant_id = ${tenant}`)
      .map((r) => r.id)
      .sort();
    expect(left).toEqual([copy, fresh].sort());
    expect(left).not.toContain(mine);
    expect(left).not.toContain(theirs);
    const [logged] = await sql<
      { n: number }[]
    >`select count(*)::int as n from platform_audit_log where action = 'platform.lab_own_projects.deleted'`;
    expect(logged!.n).toBeGreaterThanOrEqual(1);
  });
});
