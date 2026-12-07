import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, ReportDefinitionView, ReportResult } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { sendReportDefinitions } from "../src/modules/teams/report-definition-schedule.js";
import { exportUserData } from "../src/compliance/privacy.js";
import { withTenant } from "../src/db/client.js";
import type { Mail } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
  // sendReportDefinitions sends every saved report that is due, and the worker's database holds those of the
  // files before this one: put out of reach, so the rounds count only this file's reports (ADR 0360).
  await ctx.services.sql`update report_definitions set next_run_at = 'infinity' where next_run_at < 'infinity'`;
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const run = async (person: AuthResponse, spec: object) => {
  const res = await call("POST", "/v1/reports/run", person.token, spec);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as ReportResult;
};
const save = async (person: AuthResponse, body: object) => {
  const res = await call("POST", "/v1/reports/definitions", person.token, body);
  expect(res.statusCode, res.body).toBe(201);
  return res.json().definition as ReportDefinitionView;
};
const send = (mail: Mail[]) =>
  sendReportDefinitions(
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
    (await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" }))
      .statusCode,
  ).toBe(201);
  await ctx.services.sql`update users set department = 'Finance', location = 'Berlin' where id = ${learner.user.id}`;
  await ctx.services.sql`update users set department = 'Sales', location = 'Hamburg' where id = ${peer.user.id}`;
  return { owner, lead, learner, peer, team, course, lo };
}

describe("saved report definitions", () => {
  it("reports rounds, course progress, attendance and evidence with columns, filters and groups", async () => {
    const f = await fixture();
    await call("PUT", `/v1/learning-objects/${f.lo.id}/progress`, f.learner.token, { completed: true });
    await ctx.services
      .sql`update training_records set due_at = now() - interval '2 days' where user_id = ${f.peer.user.id}`;

    const rounds = await run(f.owner, {
      source: "rounds",
      columns: ["name", "department", "state"],
      groupBy: "department",
    });
    expect(rounds.total).toBe(2);
    expect(rounds.rows[0]).toEqual({
      name: expect.any(String),
      department: expect.any(String),
      state: expect.any(String),
    });
    expect(rounds.groups.map((g) => [g.label, g.total, g.rate])).toEqual([
      ["Finance", 1, 1],
      ["Sales", 1, 0],
    ]);
    const overdue = await run(f.owner, {
      source: "rounds",
      columns: ["email"],
      filters: { states: ["overdue"], location: "Hamburg" },
    });
    expect(overdue.rows).toEqual([{ email: f.peer.user.email }]);

    // Course progress: those enrolled, and those who started without an enrolment.
    await ctx.services.sql`insert into course_enrollments (tenant_id, course_id, user_id, source, due_at)
      values (${f.owner.user.tenantId}, ${f.course.id}, ${f.peer.user.id}, 'assigned', now() - interval '1 day')`;
    const progress = await run(f.owner, {
      source: "progress",
      columns: ["email", "progress", "state"],
      filters: { courseId: f.course.id },
    });
    expect(Object.fromEntries(progress.rows.map((r) => [r.email, [r.progress, r.state]]))).toEqual({
      [f.learner.user.email]: [100, "completed"],
      [f.peer.user.email]: [0, "overdue"],
    });

    const [session] = await ctx.services.sql<
      { id: string }[]
    >`insert into live_sessions (tenant_id, course_id, title, scheduled_start, host_id)
      values (${f.owner.user.tenantId}, ${f.course.id}, 'Fire drill', now() - interval '1 day', ${f.owner.user.id}) returning id`;
    await ctx.services
      .sql`insert into live_attendance_marks (tenant_id, session_id, user_id, status, minutes, note, revision, confirmed_by)
      values (${f.owner.user.tenantId}, ${session!.id}, ${f.learner.user.id}, 'present', 45, '', 1, ${f.owner.user.id}),
             (${f.owner.user.tenantId}, ${session!.id}, ${f.peer.user.id}, 'excused', 0, '', 1, ${f.owner.user.id})`;
    const attendance = await run(f.owner, {
      source: "attendance",
      columns: ["session", "state", "minutes"],
      groupBy: "session",
    });
    expect(attendance.groups).toEqual([
      expect.objectContaining({ label: "Fire drill", total: 2, counts: { present: 1, excused: 1 }, rate: 0.5 }),
    ]);

    await ctx.services
      .sql`insert into external_trainings (tenant_id, user_id, title, provider, completed_on, valid_until, passed, status, kind, source, created_by, reviewed_by, reviewed_at)
      -- fixed clock: 300 days back and 10 ahead: far from any boundary
      values (${f.owner.user.tenantId}, ${f.peer.user.id}, 'First aid', 'Red Cross', current_date - 300, current_date + 10, true, 'approved', 'external', 'manual', ${f.peer.user.id}, ${f.owner.user.id}, now())`;
    const expiring = await run(f.owner, {
      source: "evidence",
      columns: ["title", "provider", "passed"],
      filters: { expiringWithinDays: 30 },
    });
    expect(expiring.rows).toEqual([{ title: "First aid", provider: "Red Cross", passed: true }]);
    expect(
      (await run(f.owner, { source: "evidence", columns: ["title"], filters: { expiringWithinDays: 5 } })).rows,
    ).toEqual([]);

    // The team's lead sees their people; a trainer who did not make the course sees no evidence and no rounds.
    expect((await run(f.lead, { source: "rounds", columns: ["email"] })).total).toBe(2);
    const trainer = await addUser(ctx.app, f.owner, "trainer");
    expect((await run(trainer, { source: "evidence", columns: ["title"] })).total).toBe(0);
    expect((await run(trainer, { source: "rounds", columns: ["email"] })).total).toBe(0);
    expect(
      (await call("POST", "/v1/reports/run", f.learner.token, { source: "rounds", columns: ["email"] })).statusCode,
    ).toBe(403);
    // Columns and groupings belong to their source.
    expect(
      (await call("POST", "/v1/reports/run", f.owner.token, { source: "evidence", columns: ["team"] })).statusCode,
    ).toBe(400);
    expect(
      (
        await call("POST", "/v1/reports/run", f.owner.token, {
          source: "progress",
          columns: ["name"],
          groupBy: "provider",
        })
      ).statusCode,
    ).toBe(400);

    const csv = await call("POST", "/v1/reports/run/export", f.owner.token, {
      source: "rounds",
      columns: ["name", "state"],
      groupBy: "department",
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain("Rate (%)");
    expect(csv.body).toContain('"Finance","1"');
  });

  it("saves, shares and schedules reports; each recipient gets what they may see", async () => {
    const f = await fixture();
    const templates = (await call("GET", "/v1/reports/definitions", f.owner.token)).json().templates;
    expect(templates.map((t: { key: string }) => t.key)).toEqual(["overdue", "expiring", "compliance"]);
    // A learner cannot be a recipient.
    expect(
      (
        await call("POST", "/v1/reports/definitions", f.owner.token, {
          name: "Weekly",
          spec: { source: "rounds", columns: ["email"] },
          cadence: "weekly",
          recipientIds: [f.learner.user.id],
        })
      ).json().error,
    ).toBe("report_recipient_no_access");
    expect(
      (
        await call("POST", "/v1/reports/definitions", f.owner.token, {
          name: "Weekly",
          spec: { source: "rounds", columns: ["email"] },
          cadence: "weekly",
        })
      ).statusCode,
    ).toBe(400);
    const def = await save(f.owner, {
      name: "Weekly",
      spec: { source: "rounds", columns: ["email", "state"] },
      shared: true,
      cadence: "weekly",
      recipientIds: [f.owner.user.id, f.lead.user.id],
    });
    expect(def).toMatchObject({
      mine: true,
      shared: true,
      cadence: "weekly",
      recipients: expect.arrayContaining([{ id: f.lead.user.id, name: expect.any(String) }]),
    });
    expect(
      (
        await call("POST", "/v1/reports/definitions", f.owner.token, {
          name: "Weekly",
          spec: { source: "rounds", columns: ["email"] },
        })
      ).json().error,
    ).toBe("report_definition_exists");

    // Shared: the lead opens it but cannot change or remove it; a private one stays hidden.
    await save(f.owner, { name: "Private", spec: { source: "progress", columns: ["email"] } });
    const leads = (await call("GET", "/v1/reports/definitions", f.lead.token)).json()
      .definitions as ReportDefinitionView[];
    expect(leads.map((d) => [d.name, d.mine])).toEqual([["Weekly", false]]);
    expect(
      (await call("PUT", `/v1/reports/definitions/${def.id}`, f.lead.token, { name: "Mine now", spec: def.spec }))
        .statusCode,
    ).toBe(403);
    expect((await call("DELETE", `/v1/reports/definitions/${def.id}`, f.lead.token)).statusCode).toBe(403);
    expect((await ctx.services.sql`select 1 from report_definitions where id = ${def.id}`).length).toBe(1);

    // Delivered once per period, to each recipient with their own scope.
    await ctx.services.sql`update report_definitions set next_run_at = now() - interval '1 hour' where id = ${def.id}`;
    const mail: Mail[] = [];
    expect(await send(mail)).toBe(2);
    expect(await send(mail)).toBe(0);
    expect(mail.map((m) => m.to).sort()).toEqual([f.owner.user.email, f.lead.user.email].sort());
    expect(mail.every((m) => m.attachments?.[0]?.filename === "report-rounds.csv")).toBe(true);
    const [after] = await ctx.services.sql<
      { nextRunAt: Date; lastError: string | null }[]
    >`select next_run_at, last_error from report_definitions where id = ${def.id}`;
    expect(after!.nextRunAt.getTime()).toBeGreaterThan(Date.now());

    // The lead stops leading: skipped as recipient, the others still get theirs.
    await call("PUT", `/v1/teams/${f.team.id}/leads`, f.owner.token, { leads: [] });
    await ctx.services.sql`update report_definitions set next_run_at = now() - interval '1 hour' where id = ${def.id}`;
    const again: Mail[] = [];
    expect(await send(again)).toBe(1);
    expect(again[0]!.to).toBe(f.owner.user.email);
    expect(
      (
        await ctx.services.sql<{ lastError: string }[]>`select last_error from report_definitions where id = ${def.id}`
      )[0]!.lastError,
    ).toBe("recipient_skipped");

    // Export lists a person's saved reports; the owner removes theirs.
    const data = (await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) =>
      exportUserData(tx, f.owner.user.tenantId, f.owner.user.id, ctx.services.keyring),
    )) as { management: { reportDefinitions: unknown[] } };
    expect(data.management.reportDefinitions).toHaveLength(2);
    expect((await call("DELETE", `/v1/reports/definitions/${def.id}`, f.owner.token)).statusCode).toBe(200);
  });

  it("pauses a schedule when its owner no longer reports", async () => {
    const f = await fixture();
    const trainer = await addUser(ctx.app, f.owner, "trainer");
    const def = await save(trainer, {
      name: "Mine",
      spec: { source: "progress", columns: ["email"] },
      cadence: "monthly",
      recipientIds: [trainer.user.id, f.owner.user.id],
    });
    await ctx.services.sql`update users set roles = array['student']::text[] where id = ${trainer.user.id}`;
    await ctx.services.sql`update report_definitions set next_run_at = now() - interval '1 hour' where id = ${def.id}`;
    const mail: Mail[] = [];
    expect(await send(mail)).toBe(0);
    const [row] = await ctx.services.sql<
      { cadence: string; lastError: string }[]
    >`select cadence, last_error from report_definitions where id = ${def.id}`;
    expect(row).toEqual({ cadence: "none", lastError: "access_revoked" });
    // The former trainer still sees and can remove it.
    expect(
      ((await call("GET", "/v1/reports/definitions", trainer.token)).json().definitions as ReportDefinitionView[]).map(
        (d) => d.id,
      ),
    ).toEqual([def.id]);
  });
});
