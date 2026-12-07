import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  TrainingReportRequest,
  type AuthResponse,
  type ReportSubscription,
  type TrainingReport,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { reportActor, trainingReport } from "../src/modules/teams/reports.js";
import { nextReportRun, sendTrainingReports } from "../src/modules/teams/report-subscriptions.js";
import { reportCsv } from "../src/modules/teams/report-format.js";
import { exportUserData } from "../src/compliance/privacy.js";
import { addDays, endOfLocalDay, localDay } from "../src/time/calendar.js";
import { platformTimeZone } from "../src/time/platform-zone.js";
import type { Mail } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const base = "/v1/reports/training";
const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const query = async (person: AuthResponse, settings: object = { kind: "compliance" }) => {
  const res = await call("POST", base + "/query", person.token, settings);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as TrainingReport;
};
const subscribe = async (person: AuthResponse, extra: object = {}) => {
  const res = await call("POST", base + "/subscriptions", person.token, {
    name: "My report",
    cadence: "weekly",
    report: { kind: "compliance" },
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().subscription as ReportSubscription;
};
const subscriptionBody = (s: ReportSubscription, extra: object = {}) => ({
  name: s.name,
  cadence: s.cadence,
  report: s.report,
  enabled: s.enabled,
  ...extra,
});
const makeDue = (id: string) =>
  ctx.services.sql`update training_report_subscriptions set next_run_at = now() - interval '1 day' where id = ${id}`;
const send = (mail: Mail[]) =>
  sendTrainingReports(
    ctx.services.sql,
    {
      send: async (m) => {
        mail.push(m);
      },
    },
    "https://academy.test",
  );

async function fixture() {
  const owner = await signup(ctx.app);
  const lead = await addUser(ctx.app, owner, "student");
  const learner = await addUser(ctx.app, owner, "student");
  const peer = await addUser(ctx.app, owner, "student");
  const { course, lo } = await draftCourse(ctx.app, owner.token);
  expect((await call("POST", `/v1/courses/${course.id}/publish`, owner.token)).statusCode).toBe(200);
  const team = (await call("POST", "/v1/teams", owner.token, { name: "Alpha" })).json().team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id, peer.user.id] });
  await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, { leads: [{ userId: lead.user.id, kind: "lead" }] });
  expect(
    (
      await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, {
        courseId: course.id,
        kind: "mandatory",
        recurMonths: 12,
        renewDays: 1,
      })
    ).statusCode,
  ).toBe(201);
  const [record] = await ctx.services.sql<
    { id: string; requirementId: string }[]
  >`select id, requirement_id from training_records where user_id = ${learner.user.id}`;
  return { owner, lead, learner, peer, team, course, lo, record: record! };
}

describe("training report visibility and values", () => {
  it("combines current management scope with trainer-owned courses, keeping other tenants and ordinary learners out", async () => {
    const f = await fixture();
    const trainer = await addUser(ctx.app, f.owner, "trainer");
    const outsider = await addUser(ctx.app, f.owner, "student");
    const own = await draftCourse(ctx.app, trainer.token, "Trainer course");
    await call("POST", `/v1/courses/${own.course.id}/publish`, trainer.token);
    const beta = (await call("POST", "/v1/teams", f.owner.token, { name: "Beta" })).json().team;
    await call("POST", `/v1/teams/${beta.id}/members`, f.owner.token, { userIds: [outsider.user.id] });
    for (const courseId of [f.course.id, own.course.id])
      await call("POST", `/v1/teams/${beta.id}/requirements`, f.owner.token, { courseId, kind: "mandatory" });
    await call("PUT", `/v1/teams/${f.team.id}/leads`, f.owner.token, {
      leads: [
        { userId: f.lead.user.id, kind: "lead" },
        { userId: trainer.user.id, kind: "deputy" },
      ],
    });
    expect((await query(f.owner)).counts.total).toBe(4);
    expect((await query(f.lead)).rows.map((r) => r.userId).sort()).toEqual([f.learner.user.id, f.peer.user.id].sort());
    expect((await query(trainer)).counts.total).toBe(3);
    const options = (await call("GET", base + "/options", f.lead.token)).json();
    expect(options.teams).toEqual([{ id: f.team.id, name: "Alpha" }]);
    expect((await query(f.lead, { kind: "compliance", teamId: beta.id })).rows).toEqual([]);
    expect((await call("POST", base + "/query", outsider.token, { kind: "compliance" })).statusCode).toBe(403);
    const other = await signup(ctx.app);
    expect((await query(other, { kind: "compliance", courseId: f.course.id })).rows).toEqual([]);
    await call("PUT", `/v1/teams/${f.team.id}/leads`, f.owner.token, { leads: [] });
    expect((await call("POST", base + "/query", f.lead.token, { kind: "compliance" })).statusCode).toBe(403);
    expect((await query(trainer)).rows.map((r) => r.courseId)).toEqual([own.course.id]);
    await ctx.services.sql`update users set roles = array['student']::text[] where id = ${trainer.user.id}`;
    expect((await call("POST", base + "/query", trainer.token, { kind: "compliance" })).statusCode).toBe(403);
  });

  it("uses the same completion states, inclusive days of the person and team/department/manager grouping", async () => {
    const f = await fixture();
    await call("PUT", `/v1/learning-objects/${f.lo.id}/progress`, f.learner.token, { completed: true });
    const due = new Date(Date.now() - 2 * 86400_000);
    await ctx.services.sql`update training_records set due_at = ${due} where user_id = ${f.peer.user.id}`;
    await ctx.services
      .sql`update users set department = 'Finance', manager_id = ${f.lead.user.id} where id = ${f.learner.user.id}`;
    const all = await query(f.owner);
    expect(all.counts).toEqual({ total: 2, done: 1, open: 0, overdue: 1 });
    expect(all.groups[0]).toMatchObject({ total: 2, completionRate: 0.5 });
    for (const groupBy of ["department", "manager"]) {
      const grouped = await query(f.owner, { kind: "compliance", groupBy });
      expect(grouped.groups).toHaveLength(2);
      expect(grouped.groups.find((g) => g.label === null)).toMatchObject({ total: 1, overdue: 1, completionRate: 0 });
    }
    expect(
      (await query(f.owner, { kind: "compliance", department: "Finance", courseId: f.course.id, teamId: f.team.id }))
        .counts,
    ).toEqual({ total: 1, done: 1, open: 0, overdue: 0 });
    // The due date the test set, from and until the same day: the person's, in their zone (here the platform's).
    const day = localDay(platformTimeZone(), due);
    expect((await query(f.owner, { kind: "overdue", from: day, until: day })).rows.map((r) => r.userId)).toEqual([
      f.peer.user.id,
    ]);
    expect((await query(f.owner, { kind: "overdue", until: "2000-01-01" })).rows).toEqual([]);
    expect(
      (await call("POST", base + "/query", f.owner.token, { kind: "overdue", from: "2026-02-02", until: "2026-01-01" }))
        .statusCode,
    ).toBe(400);
    for (const field of ["external", "suspended_at", "erased_at"] as const) {
      await ctx.services
        .sql`update users set external = ${field === "external"}, suspended_at = ${field === "suspended_at" ? new Date() : null}, erased_at = ${field === "erased_at" ? new Date() : null} where id = ${f.peer.user.id}`;
      expect((await query(f.owner)).rows.map((r) => r.userId)).toEqual([f.learner.user.id]);
    }
  });

  it("includes exact expiry boundaries, ignores superseded evidence and exports escaped localized CSV", async () => {
    const f = await fixture();
    await call("PUT", `/v1/learning-objects/${f.lo.id}/progress`, f.learner.token, { completed: true });
    const now = new Date();
    // Expiring within 30 days: up to the end of the person's 30th day from today, in their zone (the platform's here).
    const zone = platformTimeZone();
    const last = new Date(endOfLocalDay(zone, addDays(localDay(zone, now), 30)).getTime() - 1);
    const snapshot = () =>
      withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId, userId: f.owner.user.id }, async (tx) =>
        trainingReport(
          tx,
          await reportActor(tx, f.owner.user.id),
          TrainingReportRequest.parse({ kind: "expiring", days: 30 }),
          now,
        ),
      );
    await ctx.services.sql`update training_records set valid_until = ${last} where id = ${f.record.id}`;
    expect((await snapshot()).rows).toHaveLength(1);
    await ctx.services
      .sql`update training_records set valid_until = ${new Date(last.getTime() + 1)} where id = ${f.record.id}`;
    expect((await snapshot()).rows).toEqual([]);
    await ctx.services.sql`update training_records set valid_until = ${now} where id = ${f.record.id}`;
    expect((await snapshot()).rows).toHaveLength(1);
    // Keep an old completed certificate close to expiry, but give the latest round a later validity.
    await ctx.services
      .sql`update training_records set valid_until = ${last}, opened_at = now() - interval '30 days' where id = ${f.record.id}`;
    await ctx.services
      .sql`insert into training_records (tenant_id, requirement_id, user_id, status, due_at, completed_at, valid_until)
      values (${f.owner.user.tenantId}, ${f.record.requirementId}, ${f.learner.user.id}, 'completed', now(), now(), now() + interval '1 year')`;
    expect((await snapshot()).rows).toEqual([]);
    await ctx.services
      .sql`update users set name = '=HYPERLINK("bad")', department = 'Sales,"EU"' where id = ${f.peer.user.id}`;
    await ctx.services
      .sql`update training_records set due_at = now() - interval '1 day' where user_id = ${f.peer.user.id}`;
    const overdue = await query(f.owner, { kind: "overdue" });
    const csv = reportCsv(overdue, "de");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"');
    expect(csv).toContain('"Sales,""EU"""');
    expect(csv).toContain("Überfällig");
    const exported = await call("POST", base + "/export", f.owner.token, { kind: "overdue" });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers["content-type"]).toContain("text/csv");
    expect(exported.headers["cache-control"]).toBe("no-store");
    expect(exported.body).toContain(f.peer.user.email);
    // The days are the person's (ADR 0535 W2, Z6): 24:00 on 15 March in New York (UTC-4) is 04:00Z on the 16th.
    await ctx.services.sql`update tenants set time_zone = 'America/New_York' where id = ${f.owner.user.tenantId}`;
    await ctx.services.sql`update accounts set time_zone = null, detected_time_zone = null
      where id = (select account_id from users where id = ${f.peer.user.id})`;
    await ctx.services
      .sql`update training_records set due_at = '2026-03-16T03:59:59.999Z' where user_id = ${f.peer.user.id}`;
    const late = await query(f.owner, { kind: "overdue" });
    expect(late.rows.find((r) => r.userId === f.peer.user.id)?.timeZone).toBe("America/New_York");
    const lateCsv = reportCsv(late, "de");
    expect(lateCsv).toContain('"2026-03-15"');
    expect(lateCsv).not.toContain('"2026-03-16"');
  });
});

describe("private report subscriptions and dispatch", () => {
  it("enforces owner RLS, validates inputs and includes subscriptions in privacy export/erasure", async () => {
    const f = await fixture();
    const s = await subscribe(f.lead);
    expect((await call("POST", base + "/subscriptions", f.lead.token, subscriptionBody(s))).statusCode).toBe(409);
    expect(
      (
        await call("POST", base + "/subscriptions", f.lead.token, {
          ...subscriptionBody(s),
          name: "Injected",
          recipients: ["other@example.test"],
        })
      ).statusCode,
    ).toBe(400);
    const other = await signup(ctx.app);
    for (const token of [f.owner.token, other.token]) {
      expect((await call("GET", base + "/subscriptions", token)).json().subscriptions).toEqual([]);
      expect((await call("PUT", base + "/subscriptions/" + s.id, token, subscriptionBody(s))).statusCode).toBe(404);
      expect((await call("DELETE", base + "/subscriptions/" + s.id, token)).statusCode).toBe(404);
    }
    const hidden = await withTenant(
      ctx.services.sql,
      { tenantId: f.owner.user.tenantId, userId: f.owner.user.id },
      (tx) => tx`select id from training_report_subscriptions where id = ${s.id}`,
    );
    expect(hidden).toEqual([]);
    await makeDue(s.id);
    const mail: Mail[] = [];
    await send(mail);
    const exported = await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) =>
      exportUserData(tx, f.owner.user.tenantId, f.lead.user.id, ctx.services.keyring),
    );
    expect(exported.management).toMatchObject({
      reportSubscriptions: [expect.objectContaining({ id: s.id })],
      reportDeliveries: [expect.objectContaining({ subscriptionId: s.id, attempts: 1 })],
    });
    expect((await call("DELETE", `/v1/admin/users/${f.lead.user.id}`, f.owner.token)).statusCode).toBe(200);
    expect(await ctx.services.sql`select 1 from training_report_subscriptions where id = ${s.id}`).toHaveLength(0);
    expect(
      await ctx.services.sql`select 1 from training_report_deliveries where subscription_id = ${s.id}`,
    ).toHaveLength(0);
  });

  it("retries failures without advancing the schedule, and concurrent workers send only one CSV to the current address", async () => {
    const f = await fixture();
    const s = await subscribe(f.lead);
    await makeDue(s.id);
    const [before] = await ctx.services.sql`select next_run_at from training_report_subscriptions where id = ${s.id}`;
    await sendTrainingReports(
      ctx.services.sql,
      {
        send: async () => {
          throw new Error("SMTP down");
        },
      },
      "https://academy.test",
    );
    const [failed] = await ctx.services
      .sql`select next_run_at, last_error from training_report_subscriptions where id = ${s.id}`;
    expect(failed).toMatchObject({ nextRunAt: before!.nextRunAt, lastError: "delivery_failed" });
    const address = "new-" + f.lead.user.email;
    await ctx.services.sql`update users set email = ${address}, locale = 'de' where id = ${f.lead.user.id}`;
    // Removing one person after creating the subscription must remove them from the delivered report.
    await ctx.services.sql`delete from team_members where team_id = ${f.team.id} and user_id = ${f.peer.user.id}`;
    const mail: Mail[] = [];
    await Promise.all([send(mail), send(mail)]);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: address, subject: "My report: Erfüllungsquote" });
    expect(String(mail[0]!.attachments![0]!.content)).toContain('"Alpha","1","0","1","0","0"');
    await send(mail);
    const dispatchState = await ctx.services
      .sql`select next_run_at, last_error, last_sent_at from training_report_subscriptions where id = ${s.id}`;
    expect(
      mail.map((m) => ({ to: m.to, subject: m.subject })),
      JSON.stringify(dispatchState),
    ).toHaveLength(1);
    const [delivery] = await ctx.services
      .sql`select attempts, sent_at from training_report_deliveries where subscription_id = ${s.id}`;
    expect(delivery!.attempts).toBe(2);
    expect(delivery!.sentAt).not.toBeNull();
    const [done] = await ctx.services
      .sql`select next_run_at, last_error, last_sent_at from training_report_subscriptions where id = ${s.id}`;
    expect(done!.nextRunAt.getTime()).toBeGreaterThan(Date.now());
    expect(done!.lastError).toBeNull();
    expect(done!.lastSentAt).not.toBeNull();
  });

  it("acknowledges sent mail when a concurrent worker holds the subscription lock", async () => {
    const f = await fixture(),
      s = await subscribe(f.lead);
    await makeDue(s.id);
    let release!: () => void, ready!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const locked = new Promise<void>((resolve) => {
      ready = resolve;
    });
    let blocker: Promise<unknown> | undefined,
      pid = 0,
      count = 0;
    const worker = sendTrainingReports(
      ctx.services.sql,
      {
        send: async () => {
          count++;
          blocker = ctx.services.sql.begin(async (tx) => {
            const [backend] = await tx`select pg_backend_pid() as pid`;
            pid = backend!.pid;
            await tx`select id from training_report_subscriptions where id = ${s.id} for update`;
            ready();
            await gate;
            // Same lock order as claiming a due delivery in another worker.
            await tx`select claim_id from training_report_deliveries where subscription_id = ${s.id} for update`;
          });
          await locked;
        },
      },
      "https://academy.test",
    );
    try {
      await locked;
      await expect
        .poll(async () => {
          const [state] = await ctx.services.sql`select exists (
          select 1 from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))) as waiting`;
          return state!.waiting;
        })
        .toBe(true);
    } finally {
      release();
      await Promise.all([worker, blocker]);
    }
    expect(count).toBe(1);
    const [state] = await ctx.services
      .sql`select last_error, last_sent_at from training_report_subscriptions where id = ${s.id}`;
    expect(state).toMatchObject({ lastError: null, lastSentAt: expect.any(Date) });
    await sendTrainingReports(
      ctx.services.sql,
      {
        send: async () => {
          count++;
        },
      },
      "https://academy.test",
    );
    expect(count).toBe(1);
  });

  it("pauses on revoked rights or inactive owners, while owners can still inspect or delete their subscriptions", async () => {
    const f = await fixture();
    const s = await subscribe(f.lead);
    await makeDue(s.id);
    await call("PUT", `/v1/teams/${f.team.id}/leads`, f.owner.token, { leads: [] });
    const mail: Mail[] = [];
    await send(mail);
    expect(mail).toEqual([]);
    const own = (await call("GET", base + "/subscriptions", f.lead.token)).json().subscriptions;
    expect(own).toEqual([expect.objectContaining({ id: s.id, enabled: false, lastError: "access_revoked" })]);
    expect(
      (await call("PUT", base + "/subscriptions/" + s.id, f.lead.token, subscriptionBody(s, { enabled: true })))
        .statusCode,
    ).toBe(403);
    expect((await call("DELETE", base + "/subscriptions/" + s.id, f.lead.token)).statusCode).toBe(200);
    const admin = await subscribe(f.owner);
    await makeDue(admin.id);
    await ctx.services.sql`update users set suspended_at = now() where id = ${f.owner.user.id}`;
    await send(mail);
    expect(mail).toEqual([]);
    const [paused] = await ctx.services
      .sql`select enabled, last_error from training_report_subscriptions where id = ${admin.id}`;
    expect(paused).toEqual({ enabled: false, lastError: "access_revoked" });
  });

  it("supports editing, pausing and resuming without delivering stale or paused settings", async () => {
    const f = await fixture();
    const s = await subscribe(f.lead);
    await makeDue(s.id);
    await call("PUT", base + "/subscriptions/" + s.id, f.lead.token, subscriptionBody(s, { enabled: false }));
    const mail: Mail[] = [];
    await send(mail);
    expect(mail).toEqual([]);
    const update = await call(
      "PUT",
      base + "/subscriptions/" + s.id,
      f.lead.token,
      subscriptionBody(s, { name: "New report", enabled: true, cadence: "monthly", report: { kind: "overdue" } }),
    );
    expect(update.json().subscription).toMatchObject({
      name: "New report",
      enabled: true,
      cadence: "monthly",
      report: { kind: "overdue" },
    });
    await makeDue(s.id);
    await send(mail);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.subject).toContain("New report");
    expect(mail[0]!.attachments![0]!.filename).toBe("training-overdue.csv");
    await call("DELETE", base + "/subscriptions/" + s.id, f.lead.token);
    expect(await ctx.services.sql`select 1 from training_report_deliveries where subscription_id = ${s.id}`).toEqual(
      [],
    );
  });

  it("honours active leases, invalidates them on edit and recovers expired claims after a worker crash", async () => {
    const f = await fixture();
    const s = await subscribe(f.lead);
    await makeDue(s.id);
    const sql = ctx.services.sql;
    await sql`insert into training_report_deliveries (tenant_id, subscription_id, scheduled_for, claimed_until)
      select tenant_id, id, next_run_at, now() + interval '10 minutes' from training_report_subscriptions where id = ${s.id}`;
    const mail: Mail[] = [];
    await send(mail);
    expect(mail).toEqual([]);
    await call(
      "PUT",
      base + "/subscriptions/" + s.id,
      f.lead.token,
      subscriptionBody(s, { name: "Edited during claim" }),
    );
    expect(await sql`select 1 from training_report_deliveries where subscription_id = ${s.id}`).toEqual([]);
    await send(mail);
    expect(mail).toEqual([]);
    await makeDue(s.id);
    const [stale] =
      await sql`insert into training_report_deliveries (tenant_id, subscription_id, scheduled_for, claimed_until)
      select tenant_id, id, next_run_at, now() - interval '1 minute' from training_report_subscriptions where id = ${s.id} returning claim_id`;
    await send(mail);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.subject).toContain("Edited during claim");
    const [recovered] =
      await sql`select claim_id, sent_at, attempts from training_report_deliveries where subscription_id = ${s.id}`;
    expect(recovered!.claimId).not.toBe(stale!.claimId);
    expect(recovered!.attempts).toBe(2);
    expect(recovered!.sentAt).not.toBeNull();
  });

  it("calculates strict next UTC runs at Monday/month boundaries and across December and leap years", () => {
    const next = (cadence: "weekly" | "monthly", value: string) =>
      nextReportRun(cadence, new Date(value), ["UTC"]).toISOString();
    expect(next("weekly", "2026-10-26T07:59:59Z")).toBe("2026-10-26T08:00:00.000Z");
    expect(next("weekly", "2026-10-26T08:00:00Z")).toBe("2026-11-02T08:00:00.000Z");
    expect(next("weekly", "2026-10-25T22:00:00Z")).toBe("2026-10-26T08:00:00.000Z");
    expect(next("monthly", "2026-12-31T23:59:59Z")).toBe("2027-01-01T08:00:00.000Z");
    expect(next("monthly", "2028-02-29T09:00:00Z")).toBe("2028-03-01T08:00:00.000Z");
    expect(next("monthly", "2026-11-01T07:00:00Z")).toBe("2026-11-01T08:00:00.000Z");
    expect(next("monthly", "2026-11-01T08:00:00Z")).toBe("2026-12-01T08:00:00.000Z");
  });
});
