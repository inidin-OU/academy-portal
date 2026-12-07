import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, QuizQuestion, QuizStart } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { eraseUser } from "../src/compliance/privacy.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

// ADR 0564: exam sessions one at a time, graded by their start, on record.
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

const choice = (id: string): QuizQuestion => ({
  id,
  prompt: `Question ${id}`,
  options: [
    { id: "yes", text: "Yes" },
    { id: "no", text: "No" },
  ],
  correctOptionIds: ["yes"],
  explanation: "",
});

/** A course with one quiz item, published unless asked otherwise; the learner can take it. */
async function quizCourse(content: object, { publish = true }: { publish?: boolean } = {}) {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const { course, module, lo } = await draftCourse(ctx.app, owner.token, "Exam");
  const created = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
    type: "quiz",
    title: "Final",
    durationSeconds: 300,
    skillTags: [],
    content,
  });
  expect(created.statusCode).toBe(201);
  const published = publish ? await call("POST", `/v1/courses/${course.id}/publish`, owner.token) : null;
  expect(published?.statusCode ?? 200).toBe(200);
  return { owner, learner, course, module, lesson: lo, quiz: created.json().learningObject as { id: string } };
}

const sessions = (userId: string, quizId: string) =>
  ctx.services.sql<{ id: string; state: string; courseVersionId: string | null }[]>`
    select id, state, course_version_id from quiz_sessions
    where user_id = ${userId} and learning_object_id = ${quizId} order by started_at, id`;

const start = (learner: AuthResponse, quizId: string) =>
  call("POST", `/v1/learning-objects/${quizId}/attempts/start`, learner.token);

/** A team with the learner in it that must take `courseId` (a course or a programme): opens the learner's round. */
async function required(owner: AuthResponse, learner: AuthResponse, courseId: string) {
  const team = (await call("POST", "/v1/teams", owner.token, { name: "Crew" })).json().team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
  const made = await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId, kind: "mandatory" });
  expect(made.statusCode).toBeLessThan(300);
  const [round] = await ctx.services.sql<{ openedAt: Date }[]>`
    select opened_at from training_records where user_id = ${learner.user.id} and status = 'open'`;
  expect(round).toBeDefined();
  return round!.openedAt;
}

describe("exam sessions (ADR 0564)", () => {
  it("makes one attempt of two starts at once, and continues it", async () => {
    const f = await quizCourse({ questions: [choice("a"), choice("b")], shuffle: true, timeLimitSeconds: 600 });
    const [one, two] = await Promise.all([start(f.learner, f.quiz.id), start(f.learner, f.quiz.id)]);
    expect([one!.statusCode, two!.statusCode]).toEqual([200, 200]);
    expect(one!.json<QuizStart>().sessionId).toBe(two!.json<QuizStart>().sessionId);
    const started = one!.json<QuizStart>();
    expect(Number.isNaN(Date.parse(started.serverNow ?? ""))).toBe(false);
    expect((await sessions(f.learner.user.id, f.quiz.id)).map((s) => s.state)).toEqual(["active"]);
  });

  it("counts two answers at once to a quiz with one attempt once", async () => {
    const f = await quizCourse({ questions: [choice("a")], maxAttempts: 1 });
    const answer = () =>
      call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, { answers: { a: ["no"] } });
    const results = await Promise.all([answer(), answer()]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().error).toBe("quiz_no_attempts_left");
    const [count] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from quiz_attempts where user_id = ${f.learner.user.id} and learning_object_id = ${f.quiz.id}`;
    expect(count!.n).toBe(1);
  });

  it("marks a timed attempt that ran out as expired, counts it and starts a new one", async () => {
    const f = await quizCourse({ questions: [choice("a")], timeLimitSeconds: 60, maxAttempts: 2 });
    const first = (await start(f.learner, f.quiz.id)).json<QuizStart>();
    await ctx.services.sql`
      update quiz_sessions set started_at = now() - interval '10 minutes', deadline_at = now() - interval '9 minutes'
      where id = ${first.sessionId}`;
    const late = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["yes"] },
      sessionId: first.sessionId,
    });
    expect(late.json().error).toBe("quiz_time_over");
    const second = await start(f.learner, f.quiz.id);
    expect(second.statusCode).toBe(200);
    expect(second.json<QuizStart>()).toMatchObject({ attemptsLeft: 1 });
    expect(second.json<QuizStart>().sessionId).not.toBe(first.sessionId);
    expect((await sessions(f.learner.user.id, f.quiz.id)).map((s) => s.state)).toEqual(["expired", "active"]);
  });

  it("leaves an attempt from before a new round and counts the round's attempts afresh", async () => {
    const f = await quizCourse({ questions: [choice("a")], timeLimitSeconds: 600, maxAttempts: 1 });
    const running = (await start(f.learner, f.quiz.id)).json<QuizStart>();
    const opened = await required(f.owner, f.learner, f.course.id);
    // The attempt was started before the round opened.
    await ctx.services.sql`
      update quiz_sessions set started_at = ${opened}::timestamptz - interval '1 minute' where id = ${running.sessionId}`;
    const refused = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["yes"] },
      sessionId: running.sessionId,
    });
    expect(refused.json().error).toBe("quiz_round_changed");
    const fresh = (await start(f.learner, f.quiz.id)).json<QuizStart>();
    expect(fresh).toMatchObject({ attemptsLeft: 1 });
    expect((await sessions(f.learner.user.id, f.quiz.id)).map((s) => s.state)).toEqual(["abandoned", "active"]);
  });

  it("counts attempts from a programme's round too", async () => {
    const f = await quizCourse({ questions: [choice("a")], maxAttempts: 1 });
    const failed = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["no"] },
    });
    expect(failed.statusCode).toBe(201);
    const program = (await call("POST", "/v1/programs", f.owner.token, { title: "Safety officer" })).json().program;
    const blocks = [{ title: "Exam", kind: "required", courseIds: [f.course.id] }];
    expect((await call("PUT", `/v1/programs/${program.id}/blocks`, f.owner.token, { blocks })).statusCode).toBe(200);
    expect((await call("POST", `/v1/courses/${program.id}/publish`, f.owner.token)).statusCode).toBe(200);
    const opened = await required(f.owner, f.learner, program.id);
    await ctx.services.sql`
      update quiz_attempts set created_at = ${opened}::timestamptz - interval '1 day'
      where user_id = ${f.learner.user.id} and learning_object_id = ${f.quiz.id}`;
    // The failed attempt was in no round of the programme: the programme's round has its own attempt.
    const again = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["yes"] },
    });
    expect(again.statusCode).toBe(201);
    expect(again.json()).toMatchObject({ passed: true, attemptsLeft: 0 });
  });

  it("grades by the pass mark of the start and records the course version of the start", async () => {
    const content = { questions: [choice("a"), choice("b")], timeLimitSeconds: 600, passThreshold: 0.5 };
    const f = await quizCourse(content);
    const started = (await start(f.learner, f.quiz.id)).json<QuizStart>();
    const [atStart] = await sessions(f.learner.user.id, f.quiz.id);
    expect(atStart!.courseVersionId).not.toBeNull();
    // The trainer makes the quiz stricter while the attempt runs.
    const changed = await call("PATCH", `/v1/learning-objects/${f.quiz.id}`, f.owner.token, {
      title: "Final, stricter",
      content: { ...content, passThreshold: 1 },
    });
    expect(changed.statusCode).toBe(200);
    const result = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["yes"], b: ["no"] },
      sessionId: started.sessionId,
    });
    expect(result.json()).toMatchObject({ score: 0.5, passed: true });
    const [attempt] = await ctx.services.sql<{ courseVersionId: string }[]>`
      select course_version_id from quiz_attempts where user_id = ${f.learner.user.id} and learning_object_id = ${f.quiz.id}`;
    const [progress] = await ctx.services.sql<{ courseVersionId: string }[]>`
      select course_version_id from lo_progress where user_id = ${f.learner.user.id} and learning_object_id = ${f.quiz.id}`;
    expect(attempt!.courseVersionId).toBe(atStart!.courseVersionId);
    expect(progress!.courseVersionId).toBe(atStart!.courseVersionId);
    const [held] = await ctx.services.sql<{ title: string }[]>`
      select lo ->> 'title' as title from course_versions v
      cross join jsonb_array_elements(v.snapshot -> 'modules') m
      cross join jsonb_array_elements(m -> 'learningObjects') lo
      where v.id = ${atStart!.courseVersionId} and lo ->> 'id' = ${f.quiz.id}`;
    expect(held!.title).toBe("Final");
    expect((await sessions(f.learner.user.id, f.quiz.id)).map((s) => s.state)).toEqual(["submitted"]);
  });

  it("grades a started attempt by its questions also when the quiz no longer needs a start", async () => {
    const f = await quizCourse({ questions: [choice("a")], timeLimitSeconds: 600 });
    const started = (await start(f.learner, f.quiz.id)).json<QuizStart>();
    await call("PATCH", `/v1/learning-objects/${f.quiz.id}`, f.owner.token, { content: { questions: [choice("z")] } });
    const result = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["yes"] },
      sessionId: started.sessionId,
    });
    expect(result.json()).toMatchObject({ passed: true, results: [{ questionId: "a", correct: true }] });
  });

  it("starts only a quiz that needs a start", async () => {
    const f = await quizCourse({ questions: [choice("a")], maxAttempts: 3 });
    const refused = await start(f.learner, f.quiz.id);
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toBe("quiz_start_not_needed");
    expect(await sessions(f.learner.user.id, f.quiz.id)).toHaveLength(0);
  });

  it("ends an attempt without a time limit once the course changed, so a corrected quiz isn't frozen", async () => {
    const content = { questions: [choice("a")], shuffle: true };
    const f = await quizCourse(content);
    const started = (await start(f.learner, f.quiz.id)).json<QuizStart>();
    // The trainers correct the answer key while the attempt is open.
    const fixed = { ...choice("a"), correctOptionIds: ["no"] };
    await call("PATCH", `/v1/learning-objects/${f.quiz.id}`, f.owner.token, {
      content: { ...content, questions: [fixed] },
    });
    const refused = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["yes"] },
      sessionId: started.sessionId,
    });
    expect(refused.json().error).toBe("quiz_changed");
    const fresh = (await start(f.learner, f.quiz.id)).json<QuizStart>();
    expect(fresh.sessionId).not.toBe(started.sessionId);
    expect((await sessions(f.learner.user.id, f.quiz.id)).map((s) => s.state)).toEqual(["abandoned", "active"]);
    const graded = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["no"] },
      sessionId: fresh.sessionId,
    });
    expect(graded.json()).toMatchObject({ passed: true });
  });

  it("keeps the bank questions in the course version and leaves courses without banks as they were", async () => {
    const owner = await signup(ctx.app);
    const bank = (
      await call("POST", "/v1/question-banks", owner.token, { title: "Safety", questions: [choice("x"), choice("y")] })
    ).json().bank;
    const { course, module } = await draftCourse(ctx.app, owner.token, "Drawn");
    await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
      type: "quiz",
      title: "Drawn",
      durationSeconds: 60,
      skillTags: [],
      content: { questions: [], draw: { bankIds: [bank.id], count: 1 } },
    });
    expect((await call("POST", `/v1/courses/${course.id}/publish`, owner.token)).json().version).toBe(1);
    const v1 = (await call("GET", `/v1/courses/${course.id}/versions/1`, owner.token)).json().version;
    expect(v1.snapshot.questionBanks).toHaveLength(1);
    expect(
      v1.snapshot.questionBanks[0].questions.map((q: { question: { prompt: string } }) => q.question.prompt),
    ).toEqual(["Question x", "Question y"]);

    // A course without banks: the same snapshot, byte for byte, as the definition of migration 0552.
    const plain = await quizCourse({ questions: [choice("a")] });
    const migration = readFileSync(new URL("../migrations/0552_course_branch_links.sql", import.meta.url), "utf8");
    const body = /create or replace function course_snapshot\(p_course uuid\)[^$]*\$\$([\s\S]*?)\$\$;/.exec(
      migration,
    )![1]!;
    const compare = async (id: string) =>
      (
        await ctx.services.sql.unsafe<{ now: string; before: string }[]>(
          `select course_snapshot($1::uuid)::text as now, (${body.replaceAll("p_course", "$1::uuid")})::text as before`,
          [id],
        )
      )[0]!;
    const unchanged = await compare(plain.course.id);
    expect(unchanged.now).toBe(unchanged.before);
    const withBanks = await compare(course.id);
    expect(withBanks.now).not.toBe(withBanks.before);
    // A bank id that is no uuid (content written outside the API) doesn't stop the course's versions.
    await ctx.services.sql`
      update learning_objects set content = jsonb_set(content, '{draw}', '{"bankIds": ["not-a-uuid"], "count": 1}')
      where id = ${plain.quiz.id}`;
    const odd = await compare(plain.course.id);
    expect(JSON.parse(odd.now).questionBanks).toBeUndefined();
  });

  it("lists started attempts in the export without the questions, and erasure removes them", async () => {
    const f = await quizCourse({ questions: [choice("a"), choice("b")], shuffle: true });
    await start(f.learner, f.quiz.id);
    const exported = (await call("GET", "/v1/me/export", f.learner.token)).json();
    const listed = exported.learning.examSessions as { state: string; questionIds: string[] }[];
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ state: "active" });
    expect([...listed[0]!.questionIds].sort()).toEqual(["a", "b"]);
    expect(JSON.stringify(listed)).not.toContain("Question a");
    await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) => eraseUser(tx, f.learner.user.id));
    expect(await sessions(f.learner.user.id, f.quiz.id)).toHaveLength(0);
  });

  it("starts a trainer over with their attempts, but not in their own open required training", async () => {
    const f = await quizCourse({ questions: [choice("a")], timeLimitSeconds: 600 }, { publish: false });
    expect((await start(f.owner, f.quiz.id)).statusCode).toBe(200);
    expect((await call("DELETE", `/v1/courses/${f.course.id}/my-progress`, f.owner.token)).statusCode).toBe(200);
    expect(await sessions(f.owner.user.id, f.quiz.id)).toHaveLength(0);

    await call("POST", `/v1/courses/${f.course.id}/publish`, f.owner.token);
    await required(f.owner, f.owner, f.course.id);
    const refused = await call("DELETE", `/v1/courses/${f.course.id}/my-progress`, f.owner.token);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("training_reset_forbidden");
  });

  it("starts a programme's member courses over when the programme is trained again", async () => {
    const f = await quizCourse({ questions: [choice("a")] });
    const program = (await call("POST", "/v1/programs", f.owner.token, { title: "Officer" })).json().program;
    const blocks = [{ title: "Exam", kind: "required", courseIds: [f.course.id] }];
    await call("PUT", `/v1/programs/${program.id}/blocks`, f.owner.token, { blocks });
    await call("POST", `/v1/courses/${program.id}/publish`, f.owner.token);
    await required(f.owner, f.learner, program.id);
    await call("PUT", `/v1/learning-objects/${f.lesson.id}/progress`, f.learner.token, { completed: true });
    const passed = await call("POST", `/v1/learning-objects/${f.quiz.id}/attempts`, f.learner.token, {
      answers: { a: ["yes"] },
    });
    expect(passed.json()).toMatchObject({ passed: true });
    const [done] = await ctx.services.sql<{ status: string }[]>`
      select status from training_records where user_id = ${f.learner.user.id}`;
    expect(done!.status).toBe("completed");
    const again = await call("POST", `/v1/courses/${program.id}/publish`, f.owner.token, {
      changeNote: "New rules",
      retrain: true,
    });
    expect(again.json()).toMatchObject({ retrained: 1 });
    const left = await ctx.services.sql`
      select 1 from lo_progress where user_id = ${f.learner.user.id} and learning_object_id = ${f.quiz.id}`;
    expect(left).toHaveLength(0);
  });
});
