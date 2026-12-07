import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, EvaluationInvitation, EvaluationResult } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const call = (who: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
const formBody = {
  title: "Learning feedback",
  questions: [
    { id: "useful", label: "How useful was the course?", kind: "scale" },
    { id: "comment", label: "What could improve?", kind: "text" },
  ],
};
async function fixture() {
  const owner = await signup(ctx.app),
    trainer = await addUser(ctx.app, owner, "trainer");
  const learner = await addUser(ctx.app, owner, "student");
  const course = (await call(trainer, "POST", "/v1/courses", { title: "Safety", summary: "Work safely" })).json()
    .course;
  const module = (await call(trainer, "POST", `/v1/courses/${course.id}/modules`, { title: "Basics" })).json().module;
  const lo = (
    await call(trainer, "POST", `/v1/modules/${module.id}/learning-objects`, {
      title: "Read",
      type: "reading",
      content: { text: "Please read." },
      skillTags: [],
      durationSeconds: 60,
    })
  ).json().learningObject;
  expect((await call(trainer, "POST", `/v1/courses/${course.id}/publish`)).statusCode).toBe(200);
  const created = await call(trainer, "POST", "/v1/evaluations/forms", formBody);
  expect(created.statusCode, created.body).toBe(201);
  const form = created.json();
  const opened = await call(trainer, "POST", "/v1/evaluations/campaigns", {
    formVersionId: form.versionId,
    courseId: course.id,
  });
  expect(opened.statusCode, opened.body).toBe(201);
  const campaign = opened.json().campaign;
  const finish = async (person: AuthResponse) => {
    const response = await call(person, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
    expect(response.statusCode, response.body).toBe(200);
  };
  const mine = async (person: AuthResponse) => {
    const response = await call(person, "GET", "/v1/evaluations/mine");
    expect(response.statusCode, response.body).toBe(200);
    return response.json().invitations as EvaluationInvitation[];
  };
  const submit = (person: AuthResponse, id: string, useful = 3, comment = "") =>
    call(person, "POST", `/v1/evaluations/invitations/${id}/submit`, { answers: { useful, comment } });
  const results = async () =>
    (await call(trainer, "GET", `/v1/evaluations/campaigns/${campaign.id}/results`)).json() as EvaluationResult;
  return { owner, trainer, learner, course, lo, form, campaign, finish, mine, submit, results };
}

describe("course evaluations", () => {
  it("invites after completion, freezes questionnaire versions, validates answers and deduplicates parallel submissions", async () => {
    const f = await fixture();
    expect(await f.mine(f.learner)).toEqual([]);
    await f.finish(f.learner);
    // Invitation exists before the learner visits the questionnaire page.
    expect(
      await ctx.services.sql`select id from evaluation_invitations where campaign_id = ${f.campaign.id}`,
    ).toHaveLength(1);
    const [invitation] = await f.mine(f.learner);
    const updated = await call(f.trainer, "POST", `/v1/evaluations/forms/${f.form.id}/versions`, {
      expectedVersion: 1,
      form: { title: "New questions", questions: [{ id: "different", label: "Different?", kind: "scale" }] },
    });
    expect(updated.statusCode, updated.body).toBe(201);
    expect((await f.mine(f.learner))[0]!.questions).toEqual(formBody.questions);
    expect(
      (
        await call(f.trainer, "POST", `/v1/evaluations/forms/${f.form.id}/versions`, {
          expectedVersion: 1,
          form: formBody,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await call(f.learner, "POST", `/v1/evaluations/invitations/${invitation!.id}/submit`, {
          answers: { useful: "5", comment: "" },
        })
      ).statusCode,
    ).toBe(400);
    const responses = await Promise.all([f.submit(f.learner, invitation!.id), f.submit(f.learner, invitation!.id)]);
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(
      await ctx.services.sql`select * from evaluation_responses where campaign_id = ${f.campaign.id}`,
    ).toHaveLength(1);
    await f.finish(f.learner);
    expect(await f.mine(f.learner)).toEqual([]);
  });

  it("releases only closed cohorts above the threshold and separately suppresses sparse optional comments", async () => {
    const f = await fixture();
    const people = [f.learner];
    for (let i = 1; i < 5; i++) people.push(await addUser(ctx.app, f.owner, "student"));
    for (let i = 0; i < people.length; i++) {
      const person = people[i]!;
      await f.finish(person);
      await f.submit(person, (await f.mine(person))[0]!.id, i + 1, i === 0 ? "One private comment" : "");
    }
    expect(await f.results()).toMatchObject({ state: "open", responseCount: null, questions: [] });
    expect((await call(f.trainer, "POST", `/v1/evaluations/campaigns/${f.campaign.id}/close`)).statusCode).toBe(200);
    const result = await f.results();
    expect(result).toMatchObject({
      state: "ready",
      responseCount: 5,
      questions: [
        { id: "useful", average: 3, count: 5 },
        { id: "comment", count: null, texts: [] },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("One private comment");
    for (const p of people) expect(JSON.stringify(result)).not.toContain(p.user.id);
    const stored = await ctx.services.sql`select * from evaluation_responses where campaign_id = ${f.campaign.id}`;
    for (const response of stored)
      expect(Object.keys(response).sort()).toEqual(["answers", "campaignId", "id", "tenantId"]);
  });

  it("releases enough optional comments and compares separate rounds without mixing their answers", async () => {
    const f = await fixture();
    const opened = await call(f.trainer, "POST", "/v1/evaluations/campaigns", {
      formVersionId: f.form.versionId,
      courseId: f.course.id,
    });
    const second = opened.json().campaign;
    const people = [f.learner];
    for (let i = 1; i < 5; i++) people.push(await addUser(ctx.app, f.owner, "student"));
    for (let i = 0; i < people.length; i++) {
      const person = people[i]!;
      await f.finish(person);
      for (const invitation of await f.mine(person)) {
        const response = await f.submit(
          person,
          invitation.id,
          invitation.campaign.id === f.campaign.id ? 2 : 4,
          `Suggestion ${i}`,
        );
        expect(response.statusCode, response.body).toBe(200);
      }
    }
    for (const id of [f.campaign.id, second.id]) await call(f.trainer, "POST", `/v1/evaluations/campaigns/${id}/close`);
    const firstResult = await f.results();
    const secondResult = (
      await call(f.trainer, "GET", `/v1/evaluations/campaigns/${second.id}/results`)
    ).json() as EvaluationResult;
    expect(firstResult.questions[0]!.average).toBe(2);
    expect(secondResult.questions[0]!.average).toBe(4);
    expect(firstResult.campaign.formVersionId).toBe(secondResult.campaign.formVersionId);
    expect(firstResult.questions[1]).toMatchObject({
      count: 5,
      texts: ["Suggestion 0", "Suggestion 1", "Suggestion 2", "Suggestion 3", "Suggestion 4"],
      truncated: false,
    });
  });

  it("hides small cohorts permanently, rejects late answers and accepts retries after closure", async () => {
    const f = await fixture(),
      other = await addUser(ctx.app, f.owner, "student");
    await f.finish(f.learner);
    await f.finish(other);
    const id = (await f.mine(f.learner))[0]!.id,
      lateId = (await f.mine(other))[0]!.id;
    await f.submit(f.learner, id);
    await call(f.trainer, "POST", `/v1/evaluations/campaigns/${f.campaign.id}/close`);
    expect(await f.results()).toMatchObject({ state: "insufficient", responseCount: null, questions: [] });
    expect((await f.submit(other, lateId)).json().error).toBe("evaluation_closed");
    expect((await f.submit(f.learner, id)).statusCode).toBe(200);
    expect(await f.mine(other)).toEqual([]);
    expect(
      (await call(f.trainer, "PATCH", `/v1/evaluations/campaigns/${f.campaign.id}`, { minResponses: 1 })).statusCode,
    ).toBe(404);
  });

  it("enforces current ownership, role removal and tenant isolation on every route", async () => {
    const f = await fixture();
    const stranger = await addUser(ctx.app, f.owner, "trainer");
    const foreign = await signup(ctx.app);
    await f.finish(f.learner);
    const id = (await f.mine(f.learner))[0]!.id;
    expect((await f.submit(stranger, id)).statusCode).toBe(404);
    expect((await f.submit(foreign, id)).statusCode).toBe(404);
    for (const person of [stranger, foreign]) {
      expect((await call(person, "GET", `/v1/evaluations/campaigns/${f.campaign.id}/results`)).statusCode).toBe(404);
      expect((await call(person, "POST", `/v1/evaluations/campaigns/${f.campaign.id}/close`)).statusCode).toBe(404);
      expect(
        (
          await call(person, "POST", "/v1/evaluations/campaigns", {
            formVersionId: f.form.versionId,
            courseId: f.course.id,
          })
        ).statusCode,
      ).toBe(404);
    }
    expect((await call(f.learner, "GET", "/v1/evaluations/options")).statusCode).toBe(403);
    expect(
      await withTenant(
        ctx.services.sql,
        { tenantId: foreign.user.tenantId },
        (tx) => tx`select id from evaluation_form_versions where id = ${f.form.versionId}`,
      ),
    ).toHaveLength(0);
    await ctx.services.sql`update users set roles = array['student'] where id = ${f.trainer.user.id}`;
    expect((await call(f.trainer, "GET", `/v1/evaluations/campaigns/${f.campaign.id}/results`)).statusCode).toBe(403);
    expect((await call(f.owner, "GET", `/v1/evaluations/campaigns/${f.campaign.id}/results`)).statusCode).toBe(200);
  });

  it("exports and erases invitation metadata without linking anonymous answers to the person", async () => {
    const f = await fixture();
    await f.finish(f.learner);
    await f.submit(f.learner, (await f.mine(f.learner))[0]!.id, 5, "Anonymous learning feedback");
    const exported = await call(f.owner, "GET", `/v1/admin/users/${f.learner.user.id}/export`);
    expect(exported.statusCode, exported.body).toBe(200);
    expect(exported.json().courses.evaluationInvitations).toEqual([{ campaignId: f.campaign.id, submitted: true }]);
    expect(exported.body).not.toContain("Anonymous learning feedback");
    const erased = await call(f.owner, "DELETE", `/v1/admin/users/${f.learner.user.id}`);
    expect(erased.statusCode, erased.body).toBe(200);
    expect(
      await ctx.services.sql`select id from evaluation_invitations where user_id = ${f.learner.user.id}`,
    ).toHaveLength(0);
    expect(
      await ctx.services.sql`select id from evaluation_responses where campaign_id = ${f.campaign.id}`,
    ).toHaveLength(1);
    expect([401, 403]).toContain((await call(f.learner, "GET", "/v1/evaluations/mine")).statusCode);
  });

  it("invites confirmed session attendees once and leaves absent participants out", async () => {
    const f = await fixture();
    const session = (
      await call(f.trainer, "POST", "/v1/live-sessions", {
        title: "Workshop",
        scheduledStart: new Date(Date.now() + 3600000).toISOString(),
        kind: "in_person",
        location: "Room A",
      })
    ).json().session;
    const round = await call(f.trainer, "POST", "/v1/evaluations/campaigns", {
      formVersionId: f.form.versionId,
      sessionId: session.id,
    });
    expect(round.statusCode, round.body).toBe(201);
    const registered = await call(f.learner, "POST", `/v1/live-sessions/${session.id}/register`, {});
    expect(registered.statusCode, registered.body).toBe(200);
    await call(f.trainer, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(f.trainer, "POST", `/v1/live-sessions/${session.id}/end`);
    const path = `/v1/live-sessions/${session.id}/attendance/${f.learner.user.id}`;
    const absent = await call(f.trainer, "PUT", path, { revision: 0, status: "absent", minutes: 0, note: "Checked" });
    expect(absent.statusCode, absent.body).toBe(200);
    expect(await f.mine(f.learner)).toEqual([]);
    expect(
      (await call(f.trainer, "PUT", path, { revision: 1, status: "present", minutes: 60, note: "Corrected" }))
        .statusCode,
    ).toBe(200);
    expect((await f.mine(f.learner)).map((i) => i.campaign.id)).toEqual([round.json().campaign.id]);
    await call(f.trainer, "PUT", path, { revision: 2, status: "present", minutes: 59, note: "Checked again" });
    expect(await f.mine(f.learner)).toHaveLength(1);
  });

  it("does not invite historical completions when a new round opens", async () => {
    const f = await fixture();
    await f.finish(f.learner);
    await call(f.trainer, "POST", `/v1/evaluations/campaigns/${f.campaign.id}/close`);
    const second = await call(f.trainer, "POST", "/v1/evaluations/campaigns", {
      formVersionId: f.form.versionId,
      courseId: f.course.id,
    });
    expect(second.statusCode).toBe(201);
    expect(await f.mine(f.learner)).toEqual([]);
    // Simulates the normal new required-training round resetting this lesson.
    await ctx.services
      .sql`update lo_progress set status = 'in_progress', completed_at = null where user_id = ${f.learner.user.id} and learning_object_id = ${f.lo.id}`;
    await f.finish(f.learner);
    expect((await f.mine(f.learner)).map((i) => i.campaign.id)).toEqual([second.json().campaign.id]);
  });

  it("makes a close racing with submission atomic, with no partial or late response", async () => {
    const f = await fixture();
    await f.finish(f.learner);
    const id = (await f.mine(f.learner))[0]!.id;
    const [submitted, closed] = await Promise.all([
      f.submit(f.learner, id),
      call(f.trainer, "POST", `/v1/evaluations/campaigns/${f.campaign.id}/close`),
    ]);
    expect(closed.statusCode, closed.body).toBe(200);
    expect([200, 409]).toContain(submitted.statusCode);
    const responses = await ctx.services.sql`select id from evaluation_responses where campaign_id = ${f.campaign.id}`;
    const [invitation] = await ctx.services.sql<
      { submitted: boolean }[]
    >`select submitted from evaluation_invitations where id = ${id}`;
    expect(responses.length).toBe(submitted.statusCode === 200 ? 1 : 0);
    expect(invitation!.submitted).toBe(submitted.statusCode === 200);
  });
});
