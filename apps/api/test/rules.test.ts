import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RulePreview, RuleRunView, RulesOverview, RuleView } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { runAutomation, runRule } from "../src/modules/rules/engine.js";
import { sendManagementReminders } from "../src/modules/teams/management-reminders.js";
import type { Mail } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const sweep = (mail: Mail[]) =>
  runAutomation(
    ctx.services.sql,
    {
      send: async (m) => {
        mail.push(m);
      },
    },
    "https://academy.test",
    async () => {},
  );
/** Runs one rule of one organisation now, so other tests' rules stay out of the counts. */
const runNow = (tenantId: string, ruleId: string, mail: Mail[], at?: Date) =>
  runRule(
    {
      sql: ctx.services.sql,
      mailer: {
        send: async (m) => {
          mail.push(m);
        },
      },
      webUrl: "https://academy.test",
      revoke: async () => {},
    },
    tenantId,
    ruleId,
    at,
  );
const setFields = (id: string, department: string | null, location: string | null = null) =>
  ctx.services.sql`update users set department = ${department}, location = ${location} where id = ${id}`;

describe("rules and escalations", () => {
  it("previews, then adds new people to a team, assigns a course and notifies the manager once", async () => {
    const owner = await signup(ctx.app);
    const manager = await addUser(ctx.app, owner, "student");
    const veteran = await addUser(ctx.app, owner, "student");
    await setFields(veteran.user.id, "Sales");
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Sales onboarding" })).json().team;
    const { course } = await draftCourse(ctx.app, owner.token, "Welcome");
    const rule = {
      name: "Sales starters",
      trigger: { type: "person_new" },
      conditions: [{ field: "department", op: "is", values: ["sales"] }],
      actions: [
        { type: "add_to_team", teamId: team.id },
        { type: "assign_course", courseId: course.id, dueDays: 14 },
        { type: "notify", to: "manager" },
      ],
    };
    // Learners have no rules; the preview counts people who match now.
    expect((await call("POST", "/v1/rules/preview", veteran.token, rule)).statusCode).toBe(403);
    const preview = (await call("POST", "/v1/rules/preview", owner.token, rule)).json() as RulePreview;
    expect(preview).toMatchObject({ people: 1, sample: [{ id: veteran.user.id }] });
    const created = await call("POST", "/v1/rules", owner.token, rule);
    expect(created.statusCode, created.body).toBe(201);
    const saved = created.json().rule as RuleView;

    // Someone already there is not new; a newcomer whose department arrives later is acted on then.
    const starter = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set manager_id = ${manager.user.id} where id = ${starter.user.id}`;
    const mail: Mail[] = [];
    const tenant = owner.user.tenantId;
    expect(await runNow(tenant, saved.id, mail)).toBe(0);
    await setFields(starter.user.id, "Sales");
    expect(await runNow(tenant, saved.id, mail)).toBe(1);
    expect(await runNow(tenant, saved.id, mail)).toBe(0);
    expect(mail.map((m) => m.to)).toEqual([manager.user.email]);
    expect(mail[0]!.subject).toContain("Sales starters");
    const members = await ctx.services.sql`select user_id from team_members where team_id = ${team.id}`;
    expect(members.map((m) => m.userId)).toEqual([starter.user.id]);
    const [enrolment] = await ctx.services.sql<
      { dueAt: Date | null }[]
    >`select due_at from course_enrollments where course_id = ${course.id} and user_id = ${starter.user.id}`;
    expect(enrolment?.dueAt).toBeInstanceOf(Date);

    const runs = (await call("GET", `/v1/rules/${saved.id}/runs`, owner.token)).json().runs as RuleRunView[];
    expect(runs).toEqual([
      expect.objectContaining({
        person: { id: starter.user.id, name: expect.any(String) },
        subject: "person",
        outcome: "done",
        details: [
          { action: "add_to_team", result: "added" },
          { action: "assign_course", result: "assigned" },
          { action: "notify", result: "sent:1" },
        ],
      }),
    ]);
    const overview = (await call("GET", "/v1/rules", owner.token)).json() as RulesOverview;
    expect(overview.rules).toEqual([expect.objectContaining({ id: saved.id, runs: 1 })]);
    expect(overview.options.values.department).toContain("Sales");
  });

  it("reacts to a changed field, refuses synced teams, and notifies leads about overdue rounds", async () => {
    const owner = await signup(ctx.app);
    const lead = await addUser(ctx.app, owner, "student");
    const learner = await addUser(ctx.app, owner, "student");
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Ops" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
    await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, { leads: [{ userId: lead.user.id, kind: "lead" }] });
    const { course } = await draftCourse(ctx.app, owner.token, "Safety");
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });

    const moved = (
      await call("POST", "/v1/rules", owner.token, {
        name: "Moved to Berlin",
        trigger: { type: "field_changed", field: "location" },
        conditions: [{ field: "location", op: "is", values: ["Berlin"] }],
        actions: [{ type: "notify", to: "admins" }],
      })
    ).json().rule as RuleView;
    const mail: Mail[] = [];
    await setFields(learner.user.id, null, "Hamburg");
    await runNow(owner.user.tenantId, moved.id, mail);
    await setFields(learner.user.id, null, "Berlin");
    await runNow(owner.user.tenantId, moved.id, mail);
    expect(mail.map((m) => m.to)).toEqual([owner.user.email]);
    expect(mail[0]!.text).toContain("Berlin");
    expect((await call("GET", `/v1/rules/${moved.id}/runs`, owner.token)).json().runs).toHaveLength(1);

    // Rounds only notify; a rule cannot fill a team that follows a directory or conditions.
    expect(
      (
        await call("POST", "/v1/rules", owner.token, {
          name: "Bad",
          trigger: { type: "round_overdue", days: 3 },
          actions: [{ type: "add_to_team", teamId: team.id }],
        })
      ).statusCode,
    ).toBe(400);
    const ruled = (
      await call("POST", "/v1/rules/teams", owner.token, {
        name: "Berlin",
        conditions: [{ field: "location", op: "is", values: ["Berlin"] }],
      })
    ).json().team;
    expect(
      (
        await call("POST", "/v1/rules", owner.token, {
          name: "Bad",
          trigger: { type: "person_new" },
          actions: [{ type: "add_to_team", teamId: ruled.id }],
        })
      ).json().error,
    ).toBe("rule_team_invalid");

    const overdue = (
      await call("POST", "/v1/rules", owner.token, {
        name: "Late",
        trigger: { type: "round_overdue", days: 3 },
        actions: [{ type: "notify", to: "team_leads" }],
      })
    ).json().rule as RuleView;
    await ctx.services
      .sql`update training_records set due_at = now() - interval '5 days' where user_id = ${learner.user.id}`;
    expect(
      (
        await call("POST", "/v1/rules/preview", owner.token, {
          name: "Late",
          trigger: { type: "round_overdue", days: 3 },
          actions: [{ type: "notify", to: "team_leads" }],
        })
      ).json(),
    ).toMatchObject({ people: 1, subjects: 1 });
    expect((await call("POST", `/v1/rules/${overdue.id}/run`, owner.token)).json().subjects).toBe(1);
    expect((await call("POST", `/v1/rules/${overdue.id}/run`, owner.token)).json().subjects).toBe(0);
    const [run] = (await call("GET", `/v1/rules/${overdue.id}/runs`, owner.token)).json().runs as RuleRunView[];
    expect(run).toMatchObject({ subject: "round", details: [{ action: "notify", result: "sent:1" }] });
  });

  it("keeps rule teams in step with their conditions", async () => {
    const owner = await signup(ctx.app);
    const a = await addUser(ctx.app, owner, "student");
    const b = await addUser(ctx.app, owner, "student");
    await setFields(a.user.id, "Finance", "Berlin");
    await setFields(b.user.id, "Finance", "Munich");
    const res = await call("POST", "/v1/rules/teams", owner.token, {
      name: "Finance Berlin",
      conditions: [
        { field: "department", op: "is", values: ["Finance"] },
        { field: "location", op: "one_of", values: ["Berlin", "Hamburg"] },
      ],
    });
    expect(res.statusCode, res.body).toBe(201);
    const team = res.json().team;
    expect(team.members).toBe(1);
    await setFields(b.user.id, "Finance", "Hamburg");
    await setFields(a.user.id, "Sales", "Berlin");
    await sweep([]);
    const members = await ctx.services.sql`select user_id from team_members where team_id = ${team.id}`;
    expect(members.map((m) => m.userId)).toEqual([b.user.id]);
    const teams = (await call("GET", "/v1/teams", owner.token)).json().teams as { id: string; source: string }[];
    expect(teams.find((t) => t.id === team.id)?.source).toBe("rule");
  });

  it("turns the fixed escalation into the standard rule: off until switched on, its days change, and it can be off again", async () => {
    const owner = await signup(ctx.app);
    const lead = await addUser(ctx.app, owner, "student");
    const learner = await addUser(ctx.app, owner, "student");
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Field" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
    await call("PUT", `/v1/teams/${team.id}/leads`, owner.token, { leads: [{ userId: lead.user.id, kind: "lead" }] });
    const { course } = await draftCourse(ctx.app, owner.token, "Ladders");
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    // Long overdue: an escalation on by default would tell the lead at once.
    await ctx.services
      .sql`update training_records set due_at = now() - interval '30 days' where user_id = ${learner.user.id}`;

    // Off until an administrator switches it on (DPIA, ADR 0333).
    expect(((await call("GET", "/v1/rules", owner.token)).json() as RulesOverview).escalation).toEqual({
      enabled: false,
      leadDays: 7,
      lineDays: 21,
    });
    expect(
      (await call("PUT", "/v1/rules/escalation", owner.token, { enabled: true, leadDays: 10, lineDays: 5 })).statusCode,
    ).toBe(400);
    const mail: Mail[] = [];
    // Never on a Monday: then leaders also get the weekly overview, which isn't the escalation.
    const day = new Date();
    // fixed clock: the weekday of the same now the code is given
    if (day.getUTCDay() === 1) day.setUTCDate(day.getUTCDate() + 1);
    const reminders = () =>
      sendManagementReminders(
        ctx.services.sql,
        {
          send: async (m) => {
            mail.push(m);
          },
        },
        "https://academy.test",
        day,
      );
    await reminders();
    expect(mail.filter((m) => m.to === lead.user.email)).toHaveLength(0);
    await call("PUT", "/v1/rules/escalation", owner.token, { enabled: false, leadDays: 2, lineDays: 21 });
    await reminders();
    expect(mail.filter((m) => m.to === lead.user.email)).toHaveLength(0);
    await call("PUT", "/v1/rules/escalation", owner.token, { enabled: true, leadDays: 2, lineDays: 21 });
    await reminders();
    expect(mail.filter((m) => m.to === lead.user.email)).toHaveLength(1);
  });

  it("lets only administrators fill a team that gives a role, also when the rule runs", async () => {
    const owner = await signup(ctx.app);
    const hr = await addUser(ctx.app, owner, ["hr", "student"]);
    const admins = (await call("POST", "/v1/teams", owner.token, { name: "Admins", grantsRole: "org_admin" })).json()
      .team;
    const plain = (await call("POST", "/v1/teams", owner.token, { name: "Plain" })).json().team;
    const rule = (teamId: string) => ({
      name: `Fill ${teamId}`,
      trigger: { type: "person_new" },
      actions: [{ type: "add_to_team", teamId }],
    });
    // HR fills a team without a role, never one that makes people administrators (themselves included).
    expect((await call("POST", "/v1/rules", hr.token, rule(plain.id))).statusCode).toBe(201);
    const refused = await call("POST", "/v1/rules", hr.token, rule(admins.id));
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("rule_team_grants_role");

    // A rule from before, made by HR for a team that only later gives a role, adds nobody to it.
    const made = await call("POST", "/v1/rules", hr.token, { ...rule(plain.id), name: "Later a role team" });
    expect(made.statusCode).toBe(201);
    expect((await call("PATCH", `/v1/teams/${plain.id}`, owner.token, { grantsRole: "org_admin" })).statusCode).toBe(
      200,
    );
    const starter = await addUser(ctx.app, owner, "student");
    const mail: Mail[] = [];
    await runNow(owner.user.tenantId, made.json().rule.id, mail);
    const [roles] = await ctx.services.sql<
      { roles: string[] }[]
    >`select roles from users where id = ${starter.user.id}`;
    expect(roles!.roles).toEqual(["student"]);
    const [run] = await ctx.services.sql<
      { details: unknown }[]
    >`select details from automation_rule_runs where rule_id = ${made.json().rule.id} and user_id = ${starter.user.id}`;
    expect(run?.details).toEqual([{ action: "add_to_team", result: "team_gives_role" }]);
  });

  it("counts overdue and expiring rounds in the person's days, also over a change to summer time (ADR 0535)", async () => {
    const owner = await signup(ctx.app);
    const late = await addUser(ctx.app, owner, "student");
    const proven = await addUser(ctx.app, owner, "student");
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Field" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [late.user.id, proven.user.id] });
    const { course } = await draftCourse(ctx.app, owner.token, "Ladders");
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    const zone = (userId: string, timeZone: string) =>
      ctx.services
        .sql`update accounts set time_zone = ${timeZone} where id = (select account_id from users where id = ${userId})`;
    await zone(late.user.id, "America/Los_Angeles");
    await zone(proven.user.id, "Pacific/Auckland");
    // Due at the end of 13 March 2027 in Los Angeles; summer time starts there on the 14th, so that day has 23 hours.
    await ctx.services.sql`update training_records set status = 'open', due_at = '2027-03-14T07:59:59.999Z'
      where user_id = ${late.user.id}`;
    // Valid through 14 March 2027 in Auckland (UTC+13 then): its end is 10:59:59.999 UTC that day.
    await ctx.services.sql`update training_records set status = 'completed', completed_at = '2026-03-14T00:00:00Z',
      valid_until = '2027-03-14T10:59:59.999Z' where user_id = ${proven.user.id}`;
    const rule = async (trigger: { type: string; days: number }) => {
      const made = await call("POST", "/v1/rules", owner.token, {
        name: `Days ${trigger.type}`,
        trigger,
        actions: [{ type: "notify", to: "admins" }],
      });
      expect(made.statusCode, made.body).toBeLessThan(300);
      return (made.json().rule as RuleView).id;
    };
    const overdue = await rule({ type: "round_overdue", days: 1 });
    const expiring = await rule({ type: "evidence_expiring", days: 3 });
    const run = (ruleId: string, at: string) => runNow(owner.user.tenantId, ruleId, [], new Date(at));

    // One calendar day after the deadline there is 23:59:59.999 on the 14th (summer time): 06:59:59.999 UTC on the
    // 15th, an hour before 24 hours have passed.
    expect(await run(overdue, "2027-03-15T06:59:00Z")).toBe(0);
    expect(await run(overdue, "2027-03-15T07:00:00Z")).toBe(1);
    // In Auckland 10 March 12:00 UTC is already the 11th: three days ahead is the 14th, its end included, though
    // fewer than 72 hours are left until then on the 13th's clock in UTC.
    expect(await run(expiring, "2027-03-10T10:59:00Z")).toBe(0);
    expect(await run(expiring, "2027-03-10T12:00:00Z")).toBe(1);
  });
});
