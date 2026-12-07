import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, ComplianceRequirement, ComplianceRequirementDetail, TeamDetail } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { sendTrainingReminders } from "../src/modules/teams/reminders.js";
import { middayOf } from "./time.js";

let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function course(token: string, title: string) {
  const c = await draftCourse(ctx.app, token, title);
  expect((await call("POST", `/v1/courses/${c.course.id}/publish`, token)).statusCode).toBe(200);
  return c;
}

/** A team of these members that requires the course; returns the requirement. */
async function requireCourse(
  owner: AuthResponse,
  members: AuthResponse[],
  courseId: string,
  kind: "mandatory" | "optional" = "mandatory",
) {
  const team = (await call("POST", "/v1/teams", owner.token, { name: `Team ${courseId.slice(0, 8)}` })).json()
    .team as TeamDetail;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: members.map((m) => m.user.id) });
  const res = await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId, kind });
  return (res.json().team as TeamDetail).trainings[0]!.id;
}

/** Mails about trainings (people added by an administrator also got an invitation). */
const mailsTo = (email: string) =>
  mailer.sent
    .filter((m) => m.to === email.toLowerCase() && !m.subject.startsWith("You're invited"))
    .map((m) => m.subject);

describe("training records", () => {
  it("counts who is done, who has time and who is overdue, with each person's rounds", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const { course: c, lo } = await course(owner.token, "Phishing basics");
    const id = await requireCourse(owner, [ana, ben], c.id);
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ana.token, { completed: true });
    await ctx.services
      .sql`update training_records set due_at = now() - interval '2 days' where user_id = ${ben.user.id}`;

    const [overview] = (await call("GET", "/v1/compliance", owner.token)).json()
      .requirements as ComplianceRequirement[];
    expect(overview).toMatchObject({
      requirementId: id,
      kind: "mandatory",
      course: { title: "Phishing basics" },
      counts: { done: 1, open: 0, overdue: 1 },
    });
    const detail = (await call("GET", `/v1/compliance/requirements/${id}`, owner.token)).json()
      .requirement as ComplianceRequirementDetail;
    const byId = Object.fromEntries(detail.people.map((p) => [p.userId, p]));
    expect(byId[ana.user.id]).toMatchObject({ state: "done", passed: true, dueAt: null });
    expect(byId[ana.user.id]!.completedAt).not.toBeNull();
    expect(byId[ben.user.id]).toMatchObject({ state: "overdue", completedAt: null });
    const history = (await call("GET", `/v1/compliance/people/${ana.user.id}`, owner.token)).json();
    expect(history.trainings[0].history).toEqual([expect.objectContaining({ status: "completed", passed: true })]);
  });

  it("shows trainers only their own courses; learners nothing", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const cleo = await addUser(ctx.app, owner, "student");
    const theirs = await course(trainer.token, "Product training");
    const other = await course(owner.token, "Leadership");
    await requireCourse(owner, [cleo], theirs.course.id);
    await requireCourse(owner, [cleo], other.course.id, "optional");
    const seen = (await call("GET", "/v1/compliance", trainer.token)).json().requirements as ComplianceRequirement[];
    expect(seen.map((q) => q.course.title)).toEqual(["Product training"]);
    expect((await call("GET", "/v1/compliance", owner.token)).json().requirements).toHaveLength(2);
    expect((await call("GET", "/v1/compliance", cleo.token)).statusCode).toBe(403);
  });
});

describe("training reminders", () => {
  it("mails the assignment, 14 and 3 days ahead, weekly when overdue, and the Monday overview, each once", async () => {
    const owner = await signup(ctx.app);
    const dan = await addUser(ctx.app, owner, "student");
    const eve = await addUser(ctx.app, owner, "student");
    const mandatory = await course(owner.token, "Safety at work");
    const optional = await course(owner.token, "Public speaking");
    await requireCourse(owner, [dan], mandatory.course.id);
    await requireCourse(owner, [eve], optional.course.id, "optional");
    // On a Monday every send also makes the weekly overview for every organisation the shared suite
    // has built up, which outran the timeout on CI; the overview is tested on its own below.
    // Noon in the platform zone (the people's zone here): mails to a person go out in their daytime (ADR 0535).
    const notMonday = middayOf(new Date());
    // fixed clock: the weekday of the same now the code is given
    if (notMonday.getUTCDay() === 1) notMonday.setUTCDate(notMonday.getUTCDate() + 1);
    const send = (now: Date = notMonday) => sendTrainingReminders(ctx.services.sql, mailer, "https://web.example", now);
    const setDue = (interval: string) =>
      ctx.services
        .sql`update training_records set due_at = now() + ${interval}::interval where user_id = ${dan.user.id}`;

    await send();
    expect(mailsTo(dan.user.email)).toEqual([expect.stringMatching(/^Required training: Safety at work by /)]);
    expect(mailsTo(eve.user.email)).toEqual(["Recommended training: Public speaking"]);
    await send();
    expect(mailsTo(dan.user.email)).toHaveLength(1);

    await setDue("10 days");
    await send();
    await send();
    expect(mailsTo(dan.user.email).slice(1)).toEqual([expect.stringMatching(/^Reminder: Safety at work is due on /)]);
    await setDue("2 days");
    await send();
    expect(mailsTo(dan.user.email)).toHaveLength(3);

    await setDue("-10 days");
    await send();
    await send();
    expect(mailsTo(dan.user.email).slice(3)).toEqual(["Overdue: Safety at work"]);
    // Optional trainings get no reminders.
    expect(mailsTo(eve.user.email)).toHaveLength(1);

    const monday = middayOf(new Date());
    // fixed clock: the weekday of the same now the code is given
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const digest = () =>
      mailsTo(`owner@${owner.slug}.test`).filter((s) => s.endsWith("required trainings are overdue"));
    await send(monday);
    expect(digest()).toEqual([`Org ${owner.slug}: 1 required trainings are overdue`]);
    await send(monday);
    expect(digest()).toHaveLength(1);
    // Every send scans the shared suite's accumulated tenants, not just these two people.
    // Keep all assertions while allowing the full integration dataset on a busy CI runner.
  }, 30_000);
});
