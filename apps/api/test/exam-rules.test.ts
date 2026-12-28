import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { QuizQuestion, QuizStart } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

const choice = (id: string, right: boolean): QuizQuestion => ({
  id,
  prompt: `Question ${id}`,
  options: [
    { id: "yes", text: "Yes" },
    { id: "no", text: "No" },
  ],
  correctOptionIds: [right ? "yes" : "no"],
  explanation: "",
});

/** A published course with one quiz item; the learner can take it. */
async function quizCourse(content: object) {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const { course, module } = await draftCourse(ctx.app, owner.token, "Exam");
  const created = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
    type: "quiz",
    title: "Final",
    durationSeconds: 300,
    skillTags: [],
    content,
  });
  expect(created.statusCode).toBe(201);
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  return { owner, learner, quiz: created.json().learningObject };
}

describe("exam rules", () => {
  it("draws questions from banks of the organisation only, starts on the server and grades the drawn questions", async () => {
    const owner = await signup(ctx.app);
    const bank = (
      await call("POST", "/v1/question-banks", owner.token, {
        title: "Safety",
        questions: [choice("a", true), choice("b", true), choice("c", true)],
      })
    ).json().bank;
    expect(bank).toMatchObject({ title: "Safety", questionCount: 3 });
    // A bank belongs to no course: its questions show code, but no picture or diagram (ADR 0594).
    const code = { kind: "code", language: "python", code: "print(1)" };
    const coded = await call("POST", "/v1/question-banks", owner.token, {
      title: "Code",
      questions: [{ ...choice("k", true), media: code }],
    });
    expect(coded.statusCode).toBe(201);
    const pictured = await call("POST", "/v1/question-banks", owner.token, {
      title: "Diagram",
      questions: [{ ...choice("d", true), media: { kind: "diagram", diagramId: crypto.randomUUID() } }],
    });
    expect(pictured.statusCode).toBe(400);
    const other = await signup(ctx.app);
    const foreign = (
      await call("POST", "/v1/question-banks", other.token, { title: "Theirs", questions: [choice("x", true)] })
    ).json().bank;
    const { course, module } = await draftCourse(ctx.app, owner.token, "Drawn");
    const refused = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
      type: "quiz",
      title: "Q",
      durationSeconds: 60,
      skillTags: [],
      content: { questions: [], draw: { bankIds: [foreign.id], count: 1 } },
    });
    expect(refused.json().error).toBe("question_bank_invalid");

    const lo = (
      await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
        type: "quiz",
        title: "Drawn quiz",
        durationSeconds: 60,
        skillTags: [],
        content: { questions: [], draw: { bankIds: [bank.id], count: 2 }, passThreshold: 1 },
      })
    ).json().learningObject;
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    const ana = await addUser(ctx.app, owner, "student");
    // Learners see no questions before the start.
    const seen = (await call("GET", `/v1/courses/${course.id}`, ana.token)).json();
    expect(JSON.stringify(seen)).not.toContain("Question a");
    const start: QuizStart = (await call("POST", `/v1/learning-objects/${lo.id}/attempts/start`, ana.token)).json();
    expect(start.questions).toHaveLength(2);
    expect(start.questions.every((q) => q.id.startsWith("bank:"))).toBe(true);
    // Starting again continues the same attempt.
    expect((await call("POST", `/v1/learning-objects/${lo.id}/attempts/start`, ana.token)).json().sessionId).toBe(
      start.sessionId,
    );
    expect(
      (await call("POST", `/v1/learning-objects/${lo.id}/attempts`, ana.token, { answers: {} })).json().error,
    ).toBe("quiz_start_required");
    const answers = Object.fromEntries(start.questions.map((q) => [q.id, ["yes"]]));
    const done = await call("POST", `/v1/learning-objects/${lo.id}/attempts`, ana.token, {
      answers,
      sessionId: start.sessionId,
    });
    expect(done.statusCode).toBe(201);
    expect(done.json()).toMatchObject({ score: 1, passed: true });
    expect(
      (
        await call("POST", `/v1/learning-objects/${lo.id}/attempts`, ana.token, { answers, sessionId: start.sessionId })
      ).json().error,
    ).toBe("quiz_already_submitted");
    // A bank a quiz draws from can't be deleted.
    expect((await call("DELETE", `/v1/question-banks/${bank.id}`, owner.token)).statusCode).toBe(409);
    expect((await call("GET", `/v1/question-banks/${foreign.id}`, owner.token)).statusCode).toBe(404);
  });

  it("refuses answers after the time limit and its grace", async () => {
    const { learner, quiz } = await quizCourse({ questions: [choice("q", true)], timeLimitSeconds: 60 });
    const start: QuizStart = (
      await call("POST", `/v1/learning-objects/${quiz.id}/attempts/start`, learner.token)
    ).json();
    expect(new Date(start.deadlineAt!).getTime()).toBeGreaterThan(Date.now() + 50_000);
    await ctx.services
      .sql`update quiz_sessions set deadline_at = now() - interval '31 seconds' where id = ${start.sessionId}`;
    const late = await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, {
      answers: { q: ["yes"] },
      sessionId: start.sessionId,
    });
    expect(late.json().error).toBe("quiz_time_over");
    // Within the grace it still counts.
    const again: QuizStart = (
      await call("POST", `/v1/learning-objects/${quiz.id}/attempts/start`, learner.token)
    ).json();
    expect(again.sessionId).not.toBe(start.sessionId);
    await ctx.services
      .sql`update quiz_sessions set deadline_at = now() - interval '10 seconds' where id = ${again.sessionId}`;
    const inTime = await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, {
      answers: { q: ["yes"] },
      sessionId: again.sessionId,
    });
    expect(inTime.json()).toMatchObject({ passed: true });
  });

  it("limits attempts and asks for a pause after a failed one", async () => {
    const { learner, quiz } = await quizCourse({ questions: [choice("q", true)], maxAttempts: 2, cooldownMinutes: 10 });
    const wrong = { answers: { q: ["no"] } };
    const first = (await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, wrong)).json();
    // The result says what comes next: one attempt left, after the pause.
    expect(first).toMatchObject({ passed: false, attemptsLeft: 1 });
    expect(new Date(first.retryAt).getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);
    const paused = await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, wrong);
    expect(paused.json().error).toBe("quiz_cooldown");
    expect(new Date(paused.json().retryAt).getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);
    await ctx.services
      .sql`update quiz_attempts set created_at = now() - interval '11 minutes' where learning_object_id = ${quiz.id}`;
    expect((await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, wrong)).statusCode).toBe(201);
    await ctx.services
      .sql`update quiz_attempts set created_at = now() - interval '11 minutes' where learning_object_id = ${quiz.id}`;
    expect(
      (
        await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, { answers: { q: ["yes"] } })
      ).json().error,
    ).toBe("quiz_no_attempts_left");
  });

  it("counts a timed attempt whose time ran out unsubmitted as a failed one (ADR 0499)", async () => {
    const { learner, quiz } = await quizCourse({
      questions: [choice("q", true)],
      timeLimitSeconds: 60,
      maxAttempts: 2,
      cooldownMinutes: 10,
    });
    const start = async () => call("POST", `/v1/learning-objects/${quiz.id}/attempts/start`, learner.token);
    const first: QuizStart = (await start()).json();
    expect(first.attemptsLeft).toBe(2);
    // Read the questions, let the time run out, hand nothing in.
    await ctx.services
      .sql`update quiz_sessions set deadline_at = now() - interval '31 seconds' where id = ${first.sessionId}`;
    // It counts as failed: the pause runs from its end.
    expect((await start()).json().error).toBe("quiz_cooldown");
    await ctx.services
      .sql`update quiz_sessions set deadline_at = now() - interval '11 minutes' where id = ${first.sessionId}`;
    const second: QuizStart = (await start()).json();
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(second.attemptsLeft).toBe(1);
    const result = await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, {
      answers: { q: ["no"] },
      sessionId: second.sessionId,
    });
    // The last attempt failed: the result doesn't invite another.
    expect(result.json()).toMatchObject({ passed: false, attemptsLeft: 0 });
    await ctx.services
      .sql`update quiz_attempts set created_at = now() - interval '11 minutes' where learning_object_id = ${quiz.id}`;
    expect((await start()).json().error).toBe("quiz_no_attempts_left");
  });

  it("grades the new kinds through the API", async () => {
    const { learner, quiz } = await quizCourse({
      passThreshold: 1,
      questions: [
        {
          id: "n",
          type: "number",
          prompt: "How many?",
          options: [],
          correctOptionIds: [],
          number: { value: 12, tolerance: 0 },
        },
        {
          id: "o",
          type: "order",
          prompt: "Order",
          options: [
            { id: "a", text: "First" },
            { id: "b", text: "Second" },
          ],
          correctOptionIds: ["a", "b"],
        },
      ],
    });
    const r = await call("POST", `/v1/learning-objects/${quiz.id}/attempts`, learner.token, {
      answers: { n: ["12"], o: ["a", "b"] },
    });
    expect(r.json()).toMatchObject({ passed: true, score: 1 });
  });
});
