// Restriction of processing by purpose (ADR 0297, questions 4 and 5): exceptions, liftings and the platform's
// review. One part of the person-rights-k1 tests.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  RESTRICTION_PURPOSES,
  type AuthResponse,
  type ControllerRestrictionView,
  type MyRightsView,
  type PersonView,
  type TeamDetail,
} from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  draftCourse,
  offerAiToLearners,
  platformJobRunner,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { recordEvidence } from "../src/adaptive/mastery.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { sendTrainingReminders } from "../src/modules/teams/reminders.js";
import { purposesOfAccount } from "../src/policy/person-rights.js";
import type { PlatformJobRunner } from "../src/ops/platform-jobs.js";
import { middayOf } from "./time.js";

/**
 * The corrections of ADR 0297: restriction by purpose; the consents and promotional mail are in
 * person-rights-k1.test.ts.
 */

let ctx: TestContext;
let mailer: MemoryMailer;
let runner: PlatformJobRunner;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
  runner = platformJobRunner(ctx);
}, 60_000);
afterAll(() => ctx.close());

type Who = AuthResponse | string;
const tokenOf = (u: Who) => (typeof u === "string" ? u : u.token);
const call = (u: Who, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(tokenOf(u)), ...(payload ? { payload } : {}) });
const rights = async (u: Who) => (await call(u, "GET", "/v1/me/rights")).json() as MyRightsView;
const restrict = (u: Who, purposes?: string[]) =>
  call(u, "PUT", "/v1/me/rights/restriction", {
    restricted: true,
    ground: "accuracy",
    ...(purposes ? { purposes } : {}),
  });
const sql = () => ctx.services.sql;

/** An organisation with two adult learners and a published course with a quiz. */
async function school() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const other = await addUser(ctx.app, owner, "student");
  const course = (await call(owner, "POST", "/v1/courses", { title: "Erste Hilfe", summary: "Basics" })).json().course;
  const module = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Alles" })).json().module;
  const quiz = (
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "quiz",
      title: "Quiz",
      skillTags: ["aid.basics"],
      content: {
        questions: [
          {
            id: "q1",
            prompt: "?",
            options: [
              { id: "a", text: "A" },
              { id: "b", text: "B" },
            ],
            correctOptionIds: ["a"],
            explanation: "A",
          },
        ],
      },
    })
  ).json().learningObject;
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  return { owner, learner, other, course, quiz, tenantId: owner.user.tenantId };
}

const attempt = (u: AuthResponse, quizId: string) =>
  call(u, "POST", `/v1/learning-objects/${quizId}/attempts`, { answers: { q1: ["a"] } });
const companion = (u: AuthResponse) => call(u, "POST", "/v1/mentor/conversations", {});
const evidence = (tenantId: string, userId: string) =>
  withTenant(sql(), { tenantId }, (tx) =>
    recordEvidence(tx, { tenantId, userId, skillKeys: ["aid.basics"], correct: true, source: "quiz" }),
  );
const accountOfUser = async (userId: string) =>
  (await sql()<{ accountId: string }[]>`select account_id from users where id = ${userId}`)[0]!.accountId;
const mailsTo = (email: string) => mailer.sent.filter((m) => m.to === email.toLowerCase()).map((m) => m.subject);

describe("restriction by purpose (ADR 0297, questions 4 and 5)", () => {
  it("stops only the purposes chosen; the others keep working", async () => {
    const { learner, other, quiz, tenantId } = await school();
    const set = await restrict(learner, ["coursework"]);
    expect(set.statusCode, set.body).toBe(200);
    expect((set.json() as MyRightsView).restriction?.purposes).toEqual(["coursework"]);
    // Course work is not exempt: no attempt, no progress.
    const refused = await attempt(learner, quiz.id);
    expect([refused.statusCode, refused.json().error, refused.json().purpose]).toEqual([
      403,
      "processing_restricted",
      "coursework",
    ]);
    expect(
      (await call(learner, "PUT", `/v1/learning-objects/${quiz.id}/progress`, { completed: true })).statusCode,
    ).toBe(403);
    expect((await attempt(other, quiz.id)).statusCode).toBeLessThan(300);
    // The AI and the evaluation were not chosen: they go on.
    expect((await companion(learner)).statusCode).toBe(201);
    expect((await evidence(tenantId, learner.user.id)).length).toBe(1);

    // Narrowed or widened by the person themself.
    await restrict(learner, ["ai", "communications"]);
    expect((await attempt(learner, quiz.id)).statusCode).toBeLessThan(300);
    expect((await companion(learner)).json().error).toBe("processing_restricted");
    expect(
      (
        await call(learner, "POST", "/v1/inbox", { recipientIds: [other.user.id], subject: "Hi", body: "Hello" })
      ).json(),
    ).toMatchObject({ error: "processing_restricted", purpose: "communications" });
  });

  it("pauses required-training reminders while reminders are restricted, and they come after", async () => {
    const owner = await signup(ctx.app);
    const dan = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token, "Safety at work");
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const team = (await call(owner, "POST", "/v1/teams", { name: "Safety team" })).json().team as TeamDetail;
    await call(owner, "POST", `/v1/teams/${team.id}/members`, { userIds: [dan.user.id] });
    await call(owner, "POST", `/v1/teams/${team.id}/requirements`, { courseId: course.id, kind: "mandatory" });
    await restrict(dan, ["reminders"]);
    // Noon in the platform zone (the people's zone here): mails to a person go out in their daytime (ADR 0535).
    const notMonday = middayOf(new Date());
    // fixed clock: the weekday of the same now the code is given
    if (notMonday.getUTCDay() === 1) notMonday.setUTCDate(notMonday.getUTCDate() + 1);
    const required = () => mailsTo(dan.user.email).filter((s) => s.startsWith("Required training"));
    await sendTrainingReminders(sql(), mailer, "https://web.example", notMonday);
    expect(required()).toEqual([]);
    // Lifted by the person: the reminder comes now.
    expect((await call(dan, "PUT", "/v1/me/rights/restriction", { restricted: false })).statusCode).toBe(200);
    await sendTrainingReminders(sql(), mailer, "https://web.example", notMonday);
    expect(required()).toHaveLength(1);
  });

  it("lets the organisation record an exception with its reason, for its own members only, logged and shown to the person", async () => {
    const { owner, learner, quiz } = await school();
    await restrict(learner);
    expect((await attempt(learner, quiz.id)).statusCode).toBe(403);

    // Only the organisation's administrators, and only for their own people.
    const stranger = await signup(ctx.app);
    expect((await call(stranger, "GET", `/v1/admin/people/${learner.user.id}/restriction`)).statusCode).toBe(404);
    expect((await call(learner, "GET", `/v1/admin/people/${learner.user.id}/restriction`)).statusCode).toBe(403);
    const before = (
      await call(owner, "GET", `/v1/admin/people/${learner.user.id}/restriction`)
    ).json() as ControllerRestrictionView;
    expect(before.restriction).toMatchObject({
      ground: "accuracy",
      purposes: [...RESTRICTION_PURPOSES],
      inEffect: [...RESTRICTION_PURPOSES],
    });

    // A reason is needed, and the basis must be one of Art. 18(2).
    expect(
      (
        await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/exceptions`, {
          purpose: "coursework",
          basis: "contract",
          reason: "Because we can do it.",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/exceptions`, {
          purpose: "coursework",
          basis: "consent",
          reason: "short",
        })
      ).statusCode,
    ).toBe(400);
    const granted = await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/exceptions`, {
      purpose: "coursework",
      basis: "consent",
      reason: "The learner asked in ticket 42 to hand in the final exam during the review.",
    });
    expect(granted.statusCode, granted.body).toBe(201);
    expect((granted.json() as ControllerRestrictionView).restriction?.inEffect).not.toContain("coursework");
    expect(
      (
        await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/exceptions`, {
          purpose: "coursework",
          basis: "consent",
          reason: "The same purpose once more.",
        })
      ).json().error,
    ).toBe("exception_exists");
    // That purpose goes on; the others stay restricted.
    expect((await attempt(learner, quiz.id)).statusCode).toBeLessThan(300);
    expect((await companion(learner)).statusCode).toBe(403);

    // Logged, mailed and shown to the person.
    const [logged] = await sql()<{ actorId: string; details: Record<string, unknown> }[]>`
      select actor_id, details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'person.restriction_exception_granted'`;
    expect(logged).toMatchObject({
      actorId: owner.user.id,
      details: expect.objectContaining({ purpose: "coursework", basis: "consent" }),
    });
    expect(mailsTo(learner.user.email).some((s) => s.includes("continues one processing of your data"))).toBe(true);
    const mine = await rights(learner);
    expect(mine.restriction?.exceptions).toEqual([
      expect.objectContaining({
        purpose: "coursework",
        basis: "consent",
        organisation: expect.stringContaining("Org "),
      }),
    ]);

    // Ended: restricted again at once.
    const id = (granted.json() as ControllerRestrictionView).exceptions[0]!.id;
    expect(
      (await call(owner, "DELETE", `/v1/admin/people/${learner.user.id}/restriction/exceptions/${id}`)).statusCode,
    ).toBe(200);
    expect((await attempt(learner, quiz.id)).statusCode).toBe(403);
  });

  it("keeps each organisation's exceptions and liftings to it at the database too", async () => {
    const a = await school();
    const b = await school();
    const reason = "Recorded for the database boundary check.";
    for (const s of [a, b]) {
      await restrict(s.learner);
      const accountId = await accountOfUser(s.learner.user.id);
      await sql()`insert into person_restriction_exceptions (account_id, tenant_id, restriction_since, purpose, basis, reason)
        values (${accountId}, ${s.tenantId}, (select restricted_at from person_rights where account_id = ${accountId}), 'coursework', 'consent', ${reason})`;
      await sql()`insert into person_restriction_lifts (account_id, tenant_id, restriction_since, reason, effective_at)
        values (${accountId}, ${s.tenantId}, (select restricted_at from person_rights where account_id = ${accountId}), ${reason}, now() + interval '7 days')`;
    }
    const bAccount = await accountOfUser(b.learner.user.id);
    // The platform's own decision (tenant null) for B's learner: no organisation's either.
    await sql()`insert into person_restriction_exceptions (account_id, tenant_id, restriction_since, purpose, basis, reason)
      values (${bAccount}, null, (select restricted_at from person_rights where account_id = ${bAccount}), 'ai', 'consent', ${reason})`;
    await withTenant(sql(), { tenantId: a.tenantId, userId: a.owner.user.id }, async (tx) => {
      for (const table of ["person_restriction_exceptions", "person_restriction_lifts"]) {
        const seen = await tx.unsafe<{ tenantId: string | null }[]>(
          `select tenant_id from ${table} where reason = $1`,
          [reason],
        );
        expect(
          seen.map((r) => r.tenantId),
          table,
        ).toEqual([a.tenantId]);
        const changed = await tx.unsafe(
          `update ${table} set reason = 'Changed from another organisation.' where reason = $1 and tenant_id is distinct from $2`,
          [reason, a.tenantId],
        );
        expect(changed.count, table).toBe(0);
      }
      await expect(
        tx.savepoint(
          (
            sp,
          ) => sp`insert into person_restriction_lifts (account_id, tenant_id, restriction_since, reason, effective_at)
        values (${bAccount}, ${b.tenantId}, now(), ${reason}, now() + interval '7 days')`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
    });
    // In its own organisation, the restriction still honours its exception (restriction_purposes_in as the app).
    expect((await attempt(a.learner, a.quiz.id)).statusCode).toBeLessThan(300);
    expect((await attempt(b.learner, b.quiz.id)).statusCode).toBeLessThan(300);
  });

  it("is lifted by the controller only after telling the person, never by time alone", async () => {
    const { owner, learner } = await school();
    await restrict(learner, ["ai"]);
    // Time alone lifts nothing.
    const accountId = await accountOfUser(learner.user.id);
    await sql()`update person_rights set restricted_at = now() - interval '2 years' where account_id = ${accountId}`;
    expect((await companion(learner)).statusCode).toBe(403);

    // The person can't be told: nothing is lifted.
    const send = mailer.send.bind(mailer);
    mailer.send = async () => {
      throw new Error("mail server down");
    };
    const failed = await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/lift`, {
      reason: "The data was checked and is correct.",
    });
    mailer.send = send;
    expect([failed.statusCode, failed.json().error]).toEqual([502, "notice_failed"]);
    expect((await sql()`select 1 from person_restriction_lifts where account_id = ${accountId}`).length).toBe(0);

    const lifted = await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/lift`, {
      reason: "The data was checked and is correct.",
    });
    expect(lifted.statusCode, lifted.body).toBe(200);
    expect(mailsTo(learner.user.email).some((s) => s.includes("will lift the restriction of your data"))).toBe(true);
    const lift = (lifted.json() as ControllerRestrictionView).lift!;
    expect(lift.effective).toBe(false);
    expect(new Date(lift.effectiveAt).getTime() - Date.now()).toBeGreaterThan(6 * 86_400_000);
    // Until the notice period is over the restriction stays.
    expect((await companion(learner)).statusCode).toBe(403);
    expect((await rights(learner)).restriction?.lifts).toEqual([
      expect.objectContaining({ effective: false, reason: "The data was checked and is correct." }),
    ]);

    // Then it no longer counts in this organisation; the request stays on record.
    await sql()`update person_restriction_lifts set announced_at = now() - interval '8 days', effective_at = now() - interval '1 day' where account_id = ${accountId}`;
    expect((await companion(learner)).statusCode).toBe(201);
    const people = (await call(owner, "GET", "/v1/users")).json().users as PersonView[];
    expect(people.find((p) => p.id === learner.user.id)?.rights).toMatchObject({
      restricted: false,
      restrictionRequested: true,
    });
    // A new request afterwards starts afresh.
    await call(learner, "PUT", "/v1/me/rights/restriction", {
      restricted: true,
      ground: "objection",
      purposes: ["ai"],
    });
    expect((await companion(learner)).statusCode).toBe(403);
  });

  it("is lifted by the person at once; announced liftings and exceptions end with it", async () => {
    const { owner, learner, quiz } = await school();
    await restrict(learner);
    await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/exceptions`, {
      purpose: "coursework",
      basis: "legal_claims",
      reason: "The exam result is needed for a dispute.",
    });
    await call(owner, "POST", `/v1/admin/people/${learner.user.id}/restriction/lift`, {
      reason: "The ground no longer applies.",
    });
    const off = (await call(learner, "PUT", "/v1/me/rights/restriction", { restricted: false })).json() as MyRightsView;
    expect(off.restriction).toBeNull();
    expect((await companion(learner)).statusCode).toBe(201);
    expect((await attempt(learner, quiz.id)).statusCode).toBeLessThan(300);
    const accountId = await accountOfUser(learner.user.id);
    expect(
      (await sql()`select 1 from person_restriction_exceptions where account_id = ${accountId} and ended_at is null`)
        .length,
    ).toBe(0);
    expect(
      (await sql()`select 1 from person_restriction_lifts where account_id = ${accountId} and cancelled_at is null`)
        .length,
    ).toBe(0);
    // The organisation can't restrict or widen anything itself: there is no such route.
    expect(
      (await call(owner, "PUT", `/v1/admin/people/${learner.user.id}/restriction`, { restricted: true })).statusCode,
    ).toBe(404);
  });

  it("is reviewed by the platform for its own accounts, through the console's jobs", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await catalogLearner(ctx, owner.slug);
    const accountId = await accountOfUser(learner.user.id);
    expect((await restrict(learner)).statusCode).toBe(200);
    expect((await rights(learner)).restriction?.reviewers).toContain(null);
    expect(await purposesOfAccount(sql(), accountId)).toEqual([...RESTRICTION_PURPOSES]);

    const job = async (kind: string, payload: object) => {
      const [j] = await sql()<
        { id: string }[]
      >`insert into platform_jobs (kind, payload, requested_by) values (${kind}, ${sql().json(payload as never)}, 'support@console.test') returning id`;
      while (await runner.processNext());
      return (
        await sql()<
          { status: string; error: string | null }[]
        >`select status, error from platform_jobs where id = ${j!.id}`
      )[0]!;
    };
    expect(
      await job("person_restriction_exception", {
        accountId,
        purpose: "evaluation",
        basis: "legal_claims",
        reason: "Needed for the learner's complaint.",
      }),
    ).toMatchObject({ status: "done" });
    expect(await purposesOfAccount(sql(), accountId)).not.toContain("evaluation");
    // The organisation's decisions are its own: the platform's exception doesn't count there.
    const view = (
      await call(owner, "GET", `/v1/admin/people/${learner.user.id}/restriction`)
    ).json() as ControllerRestrictionView;
    expect(view.restriction?.inEffect).toContain("evaluation");
    expect(view.exceptions).toEqual([]);
    // An organisation's own account is not the platform's to decide.
    const school2 = await school();
    await restrict(school2.learner);
    expect(
      await job("person_restriction_lift", {
        accountId: await accountOfUser(school2.learner.user.id),
        reason: "Not ours to decide at all.",
      }),
    ).toMatchObject({ status: "failed", error: "organisation_account" });
    expect(await job("person_restriction_lift", { accountId, reason: "The platform checked the data." })).toMatchObject(
      { status: "done" },
    );
    expect(mailsTo(learner.user.email).some((s) => s.includes("will lift the restriction"))).toBe(true);
  });
});
