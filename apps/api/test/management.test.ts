import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, ComplianceRequirementDetail, EmploymentPerson, MyTeamOverview } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import {
  claimOrder,
  sendManagementReminders,
  sendManualTrainingReminder,
} from "../src/modules/teams/management-reminders.js";
import type { Claims } from "../src/auth/plugin.js";
import type { Mail } from "../src/mail/mailer.js";
import { withTenant, type Sql } from "../src/db/client.js";
import { exportUserData } from "../src/compliance/privacy.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const people = async (owner: AuthResponse) =>
  (await call("GET", "/v1/admin/employment", owner.token)).json().people as EmploymentPerson[];
const scope = async (person: AuthResponse) => (await call("GET", "/v1/my-team", person.token)).json() as MyTeamOverview;
const employment = (owner: AuthResponse, userId: string, fields: object) =>
  call("PATCH", `/v1/admin/employment/${userId}`, owner.token, fields);

async function fixture() {
  const owner = await signup(ctx.app);
  const lead = await addUser(ctx.app, owner, "student");
  const deputy = await addUser(ctx.app, owner, "student");
  const boss = await addUser(ctx.app, owner, "student");
  const learner = await addUser(ctx.app, owner, "student");
  const outsider = await addUser(ctx.app, owner, "student");
  const { course, lo } = await draftCourse(ctx.app, owner.token);
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  const team = (await call("POST", "/v1/teams", owner.token, { name: "Operations" })).json().team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
  expect(
    (
      await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, {
        leads: [
          { userId: lead.user.id, kind: "lead" },
          { userId: deputy.user.id, kind: "deputy" },
        ],
      })
    ).statusCode,
  ).toBe(200);
  expect((await employment(owner, lead.user.id, { managerId: boss.user.id })).statusCode).toBe(200);
  await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
  const [record] = await ctx.services.sql<
    { id: string; requirementId: string }[]
  >`select id, requirement_id from training_records where user_id = ${learner.user.id}`;
  return { owner, lead, deputy, boss, learner, outsider, team, course, lo, record: record! };
}

describe("employment and live management scope", () => {
  it("gives a person's deadline with their zone, and filters by the day it falls on there (ADR 0535 Z6)", async () => {
    const f = await fixture();
    // The learner counts in New York: no zone of their own, the organisation's. 24:00 on 15 March there (summer time, UTC-4) is 04:00Z
    // on the 16th; the deadline is the last millisecond before it.
    await ctx.services.sql`update tenants set time_zone = 'America/New_York' where id = ${f.owner.user.tenantId}`;
    await ctx.services.sql`update accounts set time_zone = null, detected_time_zone = null
      where id = (select account_id from users where id = ${f.learner.user.id})`;
    await ctx.services.sql`update training_records set due_at = '2027-03-16T03:59:59.999Z' where id = ${f.record.id}`;
    const person = (await scope(f.lead)).people[0]!;
    expect(person.timeZone).toBe("America/New_York");
    const by = async (day: string) =>
      ((await call("GET", `/v1/my-team?dueBefore=${day}`, f.lead.token)).json() as MyTeamOverview).people[0]!.trainings;
    expect(await by("2027-03-15")).toHaveLength(1);
    expect(await by("2027-03-14")).toEqual([]);
    const detail = (await call("GET", `/v1/compliance/requirements/${f.record.requirementId}`, f.owner.token)).json()
      .requirement as ComplianceRequirementDetail;
    expect(detail.people.find((p) => p.userId === f.learner.user.id)?.timeZone).toBe("America/New_York");
  });

  it("inherits teams through the reporting line, excludes unrelated people, and revokes certificate access immediately", async () => {
    const f = await fixture();
    const { owner, lead, deputy, boss, learner, outsider, team } = f;
    expect((await scope(lead)).people.map((p) => p.userId)).toEqual([learner.user.id]);
    expect((await scope(deputy)).people.map((p) => p.userId)).toEqual([learner.user.id]);
    expect((await scope(boss)).people.map((p) => p.userId).sort()).toEqual([lead.user.id, learner.user.id].sort());
    expect((await call("GET", "/v1/my-team", outsider.token)).statusCode).toBe(403);
    expect((await call("GET", "/v1/admin/employment", lead.token)).statusCode).toBe(403);
    expect((await scope(lead)).people[0]).not.toHaveProperty("employeeNumber");
    const other = await signup(ctx.app);
    expect((await call("PUT", `/v1/teams/${team.id}/leads`, other.token, { leads: [] })).statusCode).toBe(404);
    expect(
      (
        await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, {
          leads: [{ userId: other.user.id, kind: "lead" }],
        })
      ).statusCode,
    ).toBe(404);
    expect((await scope(lead)).people[0]!.trainings).toHaveLength(1);
    const filtered = (await call("GET", "/v1/my-team?dueBefore=2000-01-01", lead.token)).json() as MyTeamOverview;
    expect(filtered.people[0]!.trainings).toEqual([]);

    await call("PUT", `/v1/learning-objects/${f.lo.id}/progress`, learner.token, { completed: true });
    expect((await call("GET", `/v1/certificates/${f.record.id}`, lead.token)).statusCode).toBe(200);
    expect((await call("GET", `/v1/certificates/${f.record.id}`, outsider.token)).statusCode).toBe(403);
    await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, { leads: [] });
    // Exactly the same tokens, with no sign-in or token refresh.
    expect((await call("GET", "/v1/me/management", lead.token)).json()).toEqual({ enabled: false });
    expect((await call("GET", `/v1/certificates/${f.record.id}`, lead.token)).statusCode).toBe(403);
    expect((await scope(boss)).people.map((p) => p.userId)).toEqual([lead.user.id]);
  });

  it("rejects self/cross-tenant/circular managers and applies a CSV reorganisation atomically", async () => {
    const owner = await signup(ctx.app);
    const a = await addUser(ctx.app, owner, "student");
    const b = await addUser(ctx.app, owner, "student");
    const other = await signup(ctx.app);
    expect((await employment(owner, a.user.id, { managerId: a.user.id })).json().error).toBe("manager_cycle");
    expect((await employment(owner, a.user.id, { managerId: other.user.id })).json().error).toBe("invalid_manager");
    expect((await employment(owner, a.user.id, { managerId: b.user.id, department: "Old" })).statusCode).toBe(200);
    expect((await employment(owner, b.user.id, { managerId: a.user.id })).json().error).toBe("manager_cycle");
    const rows = [
      { email: b.user.email, managerEmail: a.user.email },
      { email: a.user.email, managerEmail: null, department: "New", entryDate: "2024-02-29" },
    ];
    expect((await call("POST", "/v1/admin/employment/import", owner.token, { rows })).json().applied).toBe(false);
    expect((await people(owner)).find((p) => p.userId === a.user.id)).toMatchObject({
      department: "Old",
      managerId: b.user.id,
    });
    expect(
      (await call("POST", "/v1/admin/employment/import", owner.token, { rows, dryRun: false })).json().applied,
    ).toBe(true);
    expect((await people(owner)).find((p) => p.userId === a.user.id)).toMatchObject({
      department: "New",
      managerId: null,
      entryDate: "2024-02-29",
    });
    const invalid = [
      { email: a.user.email, department: "Must not persist", managerEmail: b.user.email },
      { email: b.user.email, managerEmail: a.user.email },
    ];
    const rejected = (
      await call("POST", "/v1/admin/employment/import", owner.token, { rows: invalid, dryRun: false })
    ).json();
    expect(rejected.applied).toBe(false);
    expect(rejected.rows.every((r: { error: string }) => r.error === "manager_cycle")).toBe(true);
    expect((await people(owner)).find((p) => p.userId === a.user.id)!.department).toBe("New");
    expect(
      (await call("POST", "/v1/admin/employment/import", owner.token, { rows: [rows[0], rows[0]] })).json().rows[1]
        .error,
    ).toBe("duplicate_person");

    // Concurrent individually valid changes must not produce a cycle.
    await employment(owner, b.user.id, { managerId: null });
    const concurrent = await Promise.all([
      employment(owner, a.user.id, { managerId: b.user.id }),
      employment(owner, b.user.id, { managerId: a.user.id }),
    ]);
    expect(concurrent.map((r) => r.statusCode).sort()).toEqual([200, 400]);
  });

  it("excludes external, suspended and erased people, and exports leadership and employment data", async () => {
    const { owner, lead, learner, team } = await fixture();
    for (const state of ["external", "suspended", "erased"] as const) {
      await ctx.services
        .sql`update users set external = ${state === "external"}, suspended_at = ${state === "suspended" ? new Date() : null}, erased_at = ${state === "erased" ? new Date() : null} where id = ${learner.user.id}`;
      expect((await scope(lead)).people).toEqual([]);
    }
    await ctx.services
      .sql`update users set external = false, suspended_at = null, erased_at = null where id = ${learner.user.id}`;
    await employment(owner, lead.user.id, { jobTitle: "Team lead", employeeNumber: "HR-42" });
    const exported = await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) =>
      exportUserData(tx, owner.user.tenantId, lead.user.id, ctx.services.keyring),
    );
    expect(exported.profile).toMatchObject({ jobTitle: "Team lead", employeeNumber: "HR-42" });
    expect(exported.management).toMatchObject({ teamLeadership: [{ teamId: team.id, kind: "lead" }] });
    await ctx.services.sql`update users set suspended_at = now() where id = ${lead.user.id}`;
    // A suspended person's session ends at once, from the database too (ADR 0431).
    expect((await call("GET", "/v1/me/management", lead.token)).statusCode).toBe(401);
    await ctx.services.sql`update users set suspended_at = null where id = ${lead.user.id}`;
    await employment(owner, learner.user.id, { managerId: lead.user.id });
    expect((await call("DELETE", `/v1/admin/users/${lead.user.id}`, owner.token)).statusCode).toBe(200);
    const [erased] = await ctx.services
      .sql`select job_title, employee_number, manager_id from users where id = ${lead.user.id}`;
    expect(erased).toMatchObject({ jobTitle: null, employeeNumber: null, managerId: null });
    expect((await people(owner)).find((p) => p.userId === learner.user.id)!.managerId).toBeNull();
    expect(await ctx.services.sql`select 1 from team_leads where user_id = ${lead.user.id}`).toHaveLength(0);
  });
});

describe("manager notifications", () => {
  it("names a deadline in the reminder as the learner's day, in their zone (ADR 0535 W2, Z6)", async () => {
    const { owner, lead, learner, record } = await fixture();
    const sql = ctx.services.sql;
    // 24:00 on 15 March 2027 in New York (UTC-4) is 04:00Z on the 16th: the mail says the 15th, not the UTC day.
    await sql`update tenants set time_zone = 'America/New_York' where id = ${owner.user.tenantId}`;
    await sql`update accounts set time_zone = null, detected_time_zone = null, locale = 'en'
      where id = (select account_id from users where id = ${learner.user.id})`;
    await sql`update users set locale = 'en' where id = ${learner.user.id}`;
    await sql`update training_records set due_at = '2027-03-16T03:59:59.999Z' where id = ${record.id}`;
    const sent: Mail[] = [];
    const actor: Claims = {
      sub: lead.user.id,
      tid: owner.user.tenantId,
      roles: ["student"],
      name: lead.user.name,
      email: lead.user.email,
    };
    const mailer = { send: async (mail: Mail) => void sent.push(mail) };
    const now = new Date("2027-03-20T12:00:00Z");
    await sendManualTrainingReminder(
      sql,
      mailer,
      "https://academy.test",
      { actor, personId: learner.user.id, requirementId: record.requirementId },
      now,
    );
    const day = (iso: string) => new Date(iso).toLocaleDateString("en", { dateStyle: "long", timeZone: "UTC" });
    expect(sent[0]?.text).toContain(day("2027-03-15T12:00:00Z"));
    expect(sent[0]?.text).not.toContain(day("2027-03-16T12:00:00Z"));
  });

  it("deduplicates manual reminders, retries failures, escalates at 7/21 days and scopes the weekly digest", async () => {
    const { owner, lead, deputy, boss, learner, outsider, record, team } = await fixture();
    const sql = ctx.services.sql;
    // Only this organisation: a sweep over every one the worker's earlier files made grows with them (a timeout under load).
    const own = { tenantIds: [owner.user.tenantId] };
    // The escalation is off until an administrator switches it on (ADR 0333).
    expect(
      (await call("PUT", "/v1/rules/escalation", owner.token, { enabled: true, leadDays: 7, lineDays: 21 })).statusCode,
    ).toBe(200);
    const now = new Date("2026-10-27T12:00:00Z"); // Tuesday: no digest.
    await sql`update training_records set due_at = ${new Date(now.getTime() - 8 * 86400_000)} where id = ${record.id}`;
    const sent: Mail[] = [];
    const mailer = {
      send: async (mail: Mail) => {
        sent.push(mail);
      },
    };
    const actor: Claims = {
      sub: lead.user.id,
      tid: owner.user.tenantId,
      roles: ["student"],
      name: lead.user.name,
      email: lead.user.email,
    };
    await expect(
      sendManualTrainingReminder(
        sql,
        {
          send: async () => {
            throw new Error("SMTP unavailable");
          },
        },
        "https://academy.test",
        { actor, personId: learner.user.id, requirementId: record.requirementId },
        now,
      ),
    ).rejects.toThrow("SMTP unavailable");
    const repeated = await Promise.all(
      [1, 2].map(() =>
        sendManualTrainingReminder(
          sql,
          mailer,
          "https://academy.test",
          { actor, personId: learner.user.id, requirementId: record.requirementId },
          now,
        ),
      ),
    );
    expect(repeated.sort()).toEqual([false, true]);
    expect(sent.filter((m) => m.to === learner.user.email)).toHaveLength(1);
    expect(
      (
        await call("POST", `/v1/my-team/people/${learner.user.id}/remind`, outsider.token, {
          requirementId: record.requirementId,
        })
      ).statusCode,
    ).toBe(404);

    await Promise.all([1, 2].map(() => sendManagementReminders(sql, mailer, "https://academy.test", now, own)));
    expect(sent.filter((m) => m.to === lead.user.email)).toHaveLength(1);
    expect(sent.filter((m) => m.to === deputy.user.email)).toHaveLength(1);
    expect(sent.filter((m) => m.to === boss.user.email)).toHaveLength(0);
    expect(sent.filter((m) => m.to === outsider.user.email)).toHaveLength(0);
    await sql`update training_records set due_at = ${new Date(now.getTime() - 22 * 86400_000)} where id = ${record.id}`;
    await sendManagementReminders(sql, mailer, "https://academy.test", now, own);
    expect(sent.filter((m) => m.to === boss.user.email)).toHaveLength(1);
    await sendManagementReminders(sql, mailer, "https://academy.test", now, own);
    expect(sent.filter((m) => m.to === boss.user.email)).toHaveLength(1);

    const monday = new Date("2026-11-02T12:00:00Z");
    await Promise.all([1, 2].map(() => sendManagementReminders(sql, mailer, "https://academy.test", monday, own)));
    expect(sent.filter((m) => m.to === lead.user.email)).toHaveLength(2);
    expect(sent.filter((m) => m.to === lead.user.email)[1]!.text).toContain(": 1.");
    await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, { leads: [] });
    await sendManagementReminders(sql, mailer, "https://academy.test", new Date("2026-11-09T12:00:00Z"), own);
    expect(sent.filter((m) => m.to === lead.user.email)).toHaveLength(2);
    // Without a team lead the learner's direct line manager receives the escalation.
    await employment(owner, learner.user.id, { managerId: outsider.user.id });
    await sendManagementReminders(sql, mailer, "https://academy.test", now, own);
    expect(sent.filter((m) => m.to === outsider.user.email)).toHaveLength(1);
  });

  it("escalates 7 days after the deadline in the learner's days, also over the end of summer time (ADR 0535)", async () => {
    const { owner, lead, learner, record } = await fixture();
    const sql = ctx.services.sql;
    expect(
      (await call("PUT", "/v1/rules/escalation", owner.token, { enabled: true, leadDays: 7, lineDays: 21 })).statusCode,
    ).toBe(200);
    await sql`update accounts set time_zone = 'Pacific/Auckland'
      where id = (select account_id from users where id = ${learner.user.id})`;
    // Due at the end of 3 April 2027 in Auckland (+13:00); summer time ends there on the 4th (+12:00).
    await sql`update training_records set due_at = '2027-04-03T10:59:59.999Z' where id = ${record.id}`;
    const sent: Mail[] = [];
    const mailer = {
      send: async (mail: Mail) => {
        sent.push(mail);
      },
    };
    const own = { tenantIds: [owner.user.tenantId] };
    // Seven days later at the same time there: 23:59:59.999 on the 10th, 11:59:59.999 UTC; 7 × 24 hours would be an
    // hour earlier.
    await sendManagementReminders(sql, mailer, "https://academy.test", new Date("2027-04-10T11:30:00Z"), own);
    expect(sent.filter((m) => m.to === lead.user.email)).toHaveLength(0);
    await sendManagementReminders(sql, mailer, "https://academy.test", new Date("2027-04-10T12:00:00Z"), own);
    expect(sent.filter((m) => m.to === lead.user.email)).toHaveLength(1);
  });

  it("sorts the claims by their key, whatever order the rows came in", () => {
    const c = (recordId: string, recipientId: string, kind: string) => ({ recordId, recipientId, kind });
    const sorted = [c("a", "x", "lead"), c("a", "x", "line"), c("a", "y", "lead"), c("b", "x", "lead")];
    for (const shuffled of [[...sorted].reverse(), [sorted[2]!, sorted[0]!, sorted[3]!, sorted[1]!]])
      expect(claimOrder(shuffled)).toEqual(sorted);
  });

  it("claims in one order, so two sweeps whose query plans differ do not deadlock", async () => {
    // A second API instance whose planner reads in heap order instead of index order: before the
    // claims were sorted, two such sweeps took the same rows in different orders and deadlocked.
    const heapOrder = postgres(ctx.config.databaseUrl, {
      max: 2,
      transform: { column: { from: postgres.toCamel, to: postgres.fromCamel } },
      onnotice: () => {},
      connection: {
        enable_indexscan: "off",
        enable_indexonlyscan: "off",
        enable_bitmapscan: "off",
        enable_hashjoin: "off",
        enable_mergejoin: "off",
      },
    }) as unknown as Sql;
    try {
      const owner = await signup(ctx.app);
      const boss = await addUser(ctx.app, owner, "student");
      const leads = await Promise.all([1, 2, 3, 4].map(() => addUser(ctx.app, owner, "student")));
      const learners = await Promise.all([1, 2, 3].map(() => addUser(ctx.app, owner, "student")));
      const { course } = await draftCourse(ctx.app, owner.token);
      await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
      const team = (await call("POST", "/v1/teams", owner.token, { name: "Night shift" })).json().team;
      await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: learners.map((l) => l.user.id) });
      await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, {
        leads: leads.map((l) => ({ userId: l.user.id, kind: "lead" })),
      });
      for (const l of leads) await employment(owner, l.user.id, { managerId: boss.user.id });
      await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
      const tenant = owner.user.tenantId;
      const mailer = { send: async () => {} };
      // Four weeks, the escalation on and off twice: the order itself is checked without chance below (claimOrder).
      for (let i = 0; i < 4; i++) {
        const monday = new Date(Date.UTC(2027, 0, 4 + 7 * i, 12));
        await ctx.services
          .sql`update training_records set due_at = ${new Date(monday.getTime() - 30 * 86400_000)} where tenant_id = ${tenant}`;
        await ctx.services.sql`delete from training_manager_notifications where tenant_id = ${tenant}`;
        // Every other round without the escalation, so both sweeps reach the weekly digests at once.
        await call("PUT", "/v1/rules/escalation", owner.token, { enabled: i % 2 === 0, leadDays: 7, lineDays: 21 });
        const results = await Promise.allSettled([
          sendManagementReminders(ctx.services.sql, mailer, "https://academy.test", monday, { tenantIds: [tenant] }),
          sendManagementReminders(heapOrder, mailer, "https://academy.test", monday, { tenantIds: [tenant] }),
        ]);
        expect(
          results.filter((r) => r.status === "rejected").map((r) => String((r as PromiseRejectedResult).reason)),
        ).toEqual([]);
      }
      // Each week one digest per leader: the four leads and their line manager.
      expect(await ctx.services.sql`select 1 from manager_digests where tenant_id = ${tenant}`).toHaveLength(4 * 5);
    } finally {
      await heapOrder.end();
    }
  });
});
