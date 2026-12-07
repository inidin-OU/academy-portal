import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const question = (id: string, correct: string[], options = ["a", "b", "c"]) => ({
  id,
  prompt: `Question ${id}`,
  options: options.map((o) => ({ id: o, text: `Option ${o}` })),
  correctOptionIds: correct,
  explanation: `Because ${correct.join(" and ")}`,
});

/** Published course: module 1 = [video, quiz (2 questions, pass ≥ 50%)], module 2 = [reading]. */
async function courseWithQuiz() {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const { course, module, lo: video } = await draftCourse(ctx.app, owner.token);
  const post = (url: string, payload: object) =>
    ctx.app.inject({ method: "POST", url, headers: bearer(owner.token), payload });
  const quiz = (
    await post(`/v1/modules/${module.id}/learning-objects`, {
      type: "quiz",
      title: "Services quiz",
      skillTags: ["k8s.services"],
      content: { questions: [question("q1", ["a"]), question("q2", ["b", "c"])], passThreshold: 0.5 },
    })
  ).json().learningObject;
  const module2 = (await post(`/v1/courses/${course.id}/modules`, { title: "Ingress" })).json().module;
  const reading = (
    await post(`/v1/modules/${module2.id}/learning-objects`, {
      type: "reading",
      title: "Ingress notes",
      content: { body: "Read me" },
    })
  ).json().learningObject;
  await post(`/v1/courses/${course.id}/publish`, {});
  return { owner, learner, course, video, quiz, reading };
}

const attempt = (token: string, loId: string, answers: Record<string, string[]>) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${loId}/attempts`,
    headers: bearer(token),
    payload: { answers },
  });

const progressOf = async (token: string, courseId: string) =>
  (await ctx.app.inject({ method: "GET", url: `/v1/courses/${courseId}/progress`, headers: bearer(token) })).json()
    .progress;

const statements = async (user: AuthResponse, query = "") =>
  (await ctx.app.inject({ method: "GET", url: `/v1/xapi/statements${query}`, headers: bearer(user.token) })).json()
    .statements as {
    verb: { id: string };
    actor: { account: { name: string } };
    object: { id: string };
    result?: { score?: { scaled: number }; success?: boolean };
  }[];

describe("quizzes", () => {
  it("never sends answers to learners, but does to authors", async () => {
    const { owner, learner, course } = await courseWithQuiz();
    const view = async (u: AuthResponse) =>
      (await ctx.app.inject({ method: "GET", url: `/v1/courses/${course.id}`, headers: bearer(u.token) })).json().course
        .modules[0].learningObjects[1].content;
    const learnerQuiz = await view(learner);
    expect(JSON.stringify(learnerQuiz)).not.toMatch(/correctOptionIds|explanation|Because/);
    expect(learnerQuiz.questions[1]).toMatchObject({ id: "q2", multiple: true });
    expect((await view(owner)).questions[0].correctOptionIds).toEqual(["a"]);
  });

  it("grades on the server, records attempts and completes the quiz on a pass", async () => {
    const { learner, course, quiz } = await courseWithQuiz();

    const fail = await attempt(learner.token, quiz.id, { q1: ["b"], q2: ["b"] });
    expect(fail.statusCode).toBe(201);
    expect(fail.json()).toMatchObject({ score: 0, passed: false });
    expect(fail.json().results[1]).toEqual({
      questionId: "q2",
      correct: false,
      correctOptionIds: ["b", "c"],
      explanation: "Because b and c",
    });
    expect((await progressOf(learner.token, course.id)).completedLearningObjectIds).not.toContain(quiz.id);

    const pass = (await attempt(learner.token, quiz.id, { q1: ["a"], q2: ["c"] })).json();
    expect(pass).toMatchObject({ score: 0.5, passed: true });
    expect((await progressOf(learner.token, course.id)).completedLearningObjectIds).toContain(quiz.id);

    // A second pass is recorded but does not complete the quiz twice.
    await attempt(learner.token, quiz.id, { q1: ["a"], q2: ["c", "b"] });
    const verbs = (await statements(learner)).map((s) => s.verb.id.split("/").pop());
    expect(verbs.sort()).toEqual(["completed", "failed", "passed", "passed"]);
    const scored = (await statements(learner)).find((s) => s.verb.id.endsWith("/failed"))!;
    expect(scored.result).toEqual({ score: { scaled: 0 }, success: false });
    expect(scored.object.id).toBe(`urn:academy:lo:${quiz.id}`);

    const events = await ctx.services.sql<{ type: string; payload: { data: { kind: string; skillTags: string[] } } }[]>`
      select type, payload from outbox where tenant_id = ${learner.user.tenantId} and type in ('assessment.scored', 'lo.completed') order by seq
    `;
    expect(events.map((e) => e.type)).toEqual([
      "assessment.scored",
      "assessment.scored",
      "lo.completed",
      "assessment.scored",
    ]);
    expect(events[0]!.payload.data).toMatchObject({ kind: "quiz", skillTags: ["k8s.services"] });
  });

  it("rejects attempts on drafts, non-quizzes and invalid quiz definitions", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { lo, module } = await draftCourse(ctx.app, owner.token);
    expect((await attempt(learner.token, lo.id, {})).statusCode).toBe(404);
    expect((await attempt(owner.token, lo.id, {})).statusCode).toBe(400);
    const bad = await ctx.app.inject({
      method: "POST",
      url: `/v1/modules/${module.id}/learning-objects`,
      headers: bearer(owner.token),
      payload: { type: "quiz", title: "Broken", content: { questions: [question("q1", ["zzz"])] } },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toMatch(/correctOptionIds/);
  });
});

describe("in-video checkpoints", () => {
  it("lets authors add checkpoints and learners answer them without seeing the answer first", async () => {
    const { owner, learner, course, video } = await courseWithQuiz();
    const patch = await ctx.app.inject({
      method: "PATCH",
      url: `/v1/learning-objects/${video.id}`,
      headers: bearer(owner.token),
      payload: { content: { checkpoints: [{ id: "cp1", atMs: 4000, question: question("cq", ["b"]) }] } },
    });
    expect(patch.statusCode).toBe(200);

    const learnerVideo = (
      await ctx.app.inject({ method: "GET", url: `/v1/courses/${course.id}`, headers: bearer(learner.token) })
    ).json().course.modules[0].learningObjects[0];
    expect(learnerVideo.content.checkpoints).toEqual([
      {
        id: "cp1",
        atMs: 4000,
        question: { id: "cq", prompt: "Question cq", options: expect.any(Array), multiple: false },
      },
    ]);

    const answer = (optionIds: string[], cp = "cp1") =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/learning-objects/${video.id}/checkpoints/${cp}/answer`,
        headers: bearer(learner.token),
        payload: { optionIds },
      });
    expect((await answer(["a"])).json()).toEqual({ correct: false, correctOptionIds: ["b"], explanation: "Because b" });
    expect((await answer(["b"])).json().correct).toBe(true);
    expect((await answer(["b"], "nope")).statusCode).toBe(404);
    const answered = (await statements(learner)).filter((s) => s.verb.id.endsWith("/answered"));
    expect(answered.map((s) => s.result?.success)).toEqual([true, false]);
    expect(answered[0]!.object.id).toBe(`urn:academy:lo:${video.id}:checkpoint:cp1`);
  });

  it("does not let content edits swap the attached video", async () => {
    const { owner, video } = await courseWithQuiz();
    const res = await ctx.app.inject({
      method: "PATCH",
      url: `/v1/learning-objects/${video.id}`,
      headers: bearer(owner.token),
      payload: { content: { videoAssetId: "00000000-0000-4000-8000-000000000000", checkpoints: [] } },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("video_locked");
  });
});

describe("progress", () => {
  it("tracks positions and completion and walks the course in order", async () => {
    const { learner, course, video, quiz, reading } = await courseWithQuiz();
    const put = (loId: string, payload: object) =>
      ctx.app.inject({
        method: "PUT",
        url: `/v1/learning-objects/${loId}/progress`,
        headers: bearer(learner.token),
        payload,
      });

    expect(await progressOf(learner.token, course.id)).toEqual({
      courseId: course.id,
      completedLearningObjectIds: [],
      positions: {},
      nextLearningObjectId: video.id,
      percentComplete: 0,
    });

    await put(video.id, { positionMs: 42_000 });
    expect((await progressOf(learner.token, course.id)).positions).toEqual({ [video.id]: 42_000 });

    await put(video.id, { positionMs: 300_000, completed: true });
    await put(video.id, { completed: true }); // idempotent
    expect((await put(quiz.id, { completed: true })).statusCode).toBe(400);
    let p = await progressOf(learner.token, course.id);
    expect(p).toMatchObject({ nextLearningObjectId: quiz.id, percentComplete: 33, positions: { [video.id]: 300_000 } });

    await attempt(learner.token, quiz.id, { q1: ["a"], q2: ["b", "c"] });
    await put(reading.id, { completed: true });
    p = await progressOf(learner.token, course.id);
    expect(p).toMatchObject({ nextLearningObjectId: null, percentComplete: 100 });
    expect(p.completedLearningObjectIds).toEqual([video.id, quiz.id, reading.id]);

    const completions = (await statements(learner)).filter((s) => s.verb.id.endsWith("/completed"));
    expect(completions).toHaveLength(3);
  });

  it("keeps progress private to each learner", async () => {
    const { owner, learner, course, video } = await courseWithQuiz();
    const other = await addUser(ctx.app, owner, "student");
    await ctx.app.inject({
      method: "PUT",
      url: `/v1/learning-objects/${video.id}/progress`,
      headers: bearer(learner.token),
      payload: { completed: true },
    });
    expect((await progressOf(other.token, course.id)).completedLearningObjectIds).toEqual([]);
    // Learners read their own statements; admins read the tenant's.
    expect(await statements(other)).toEqual([]);
    const all = await statements(owner, `?activity=${encodeURIComponent(`urn:academy:lo:${video.id}`)}`);
    expect(all.map((s) => s.actor.account.name)).toEqual([learner.user.id]);
  });
});

describe("trying a course before publishing", () => {
  it("lets its trainer work through a draft as a learner and start over", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const { course, module } = await draftCourse(ctx.app, trainer.token);
    const quiz = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/modules/${module.id}/learning-objects`,
        headers: bearer(trainer.token),
        payload: { type: "quiz", title: "Check", content: { questions: [question("q1", ["a"])], passThreshold: 0.5 } },
      })
    ).json().learningObject;

    // A draft: learners can't open it, its trainer can take it like a learner.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/courses/${course.id}/progress`,
          headers: bearer(learner.token),
        })
      ).statusCode,
    ).toBe(404);
    expect((await attempt(trainer.token, quiz.id, { q1: ["a"] })).json()).toMatchObject({ passed: true });
    expect((await progressOf(trainer.token, course.id)).completedLearningObjectIds).toEqual([quiz.id]);

    const reset = (u: AuthResponse) =>
      ctx.app.inject({ method: "DELETE", url: `/v1/courses/${course.id}/my-progress`, headers: bearer(u.token) });
    expect((await reset(learner)).statusCode).toBe(403);
    expect((await reset(trainer)).statusCode).toBe(200);
    expect(await progressOf(trainer.token, course.id)).toMatchObject({
      completedLearningObjectIds: [],
      percentComplete: 0,
    });
    const [left] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from quiz_attempts where learning_object_id = ${quiz.id}`;
    expect(left!.n).toBe(0);
  });
});
