import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SubmissionView } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function assignmentCourse(content: object) {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const { course, module } = await draftCourse(ctx.app, owner.token, "Writing");
  const created = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
    type: "assignment",
    title: "Essay",
    durationSeconds: 1800,
    skillTags: [],
    content,
  });
  expect(created.statusCode).toBe(201);
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  return { owner, learner, course, item: created.json().learningObject };
}

describe("assessed submissions", () => {
  it("hands in, grades against the rubric, hands back and completes on passing", async () => {
    const { owner, learner, item } = await assignmentCourse({
      instructions: "Describe the escape routes.",
      allowText: true,
      allowFile: true,
      rubric: [
        { id: "c1", criterion: "Complete", maxPoints: 10 },
        { id: "c2", criterion: "Correct", maxPoints: 10 },
      ],
      passPoints: 12,
    });
    expect(
      (await call("PUT", `/v1/learning-objects/${item.id}/progress`, learner.token, { completed: true })).json().error,
    ).toBe("assignment_completion");
    expect(
      (await call("POST", `/v1/learning-objects/${item.id}/submissions`, learner.token, { text: "  " })).json().error,
    ).toBe("assignment_empty");

    // A file is uploaded first and handed in by its token; a token for someone else's file is refused.
    const upload = await ctx.app.inject({
      method: "POST",
      url: `/v1/learning-objects/${item.id}/submissions/file`,
      headers: { ...bearer(learner.token), "content-type": "application/octet-stream", "x-file-name": "routes.pdf" },
      payload: Buffer.from("%PDF-1.4 escape routes"),
    });
    expect(upload.statusCode).toBe(201);
    const { fileToken } = upload.json();
    const other = await addUser(ctx.app, owner, "student");
    expect(
      (await call("POST", `/v1/learning-objects/${item.id}/submissions`, other.token, { fileToken })).json().error,
    ).toBe("assignment_file_invalid");

    const first = await call("POST", `/v1/learning-objects/${item.id}/submissions`, learner.token, {
      text: "Stairs A and B.",
      fileToken,
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().submission).toMatchObject({ attempt: 1, status: "submitted", file: { name: "routes.pdf" } });
    expect(
      (await call("POST", `/v1/learning-objects/${item.id}/submissions`, learner.token, { text: "again" })).json()
        .error,
    ).toBe("assignment_waiting");

    // Learners have no queue; the trainer sees the submission, and its file.
    expect((await call("GET", "/v1/assignments/queue", learner.token)).statusCode).toBe(403);
    const queue = (await call("GET", "/v1/assignments/queue", owner.token)).json().submissions as SubmissionView[];
    const mine = queue.find((s) => s.learner?.id === learner.user.id)!;
    expect(mine).toMatchObject({ item: { id: item.id, title: "Essay" }, text: "Stairs A and B." });
    expect(
      (await ctx.app.inject({ method: "GET", url: mine.file!.url, headers: bearer(owner.token) })).statusCode,
    ).toBe(200);

    // Too few points: not passed, whatever the trainer clicked; a criterion above its maximum is refused.
    expect(
      (
        await call("POST", `/v1/submissions/${mine.id}/grade`, owner.token, {
          decision: "pass",
          rubricScores: { c1: 11 },
        })
      ).statusCode,
    ).toBe(400);
    const failed = await call("POST", `/v1/submissions/${mine.id}/grade`, owner.token, {
      decision: "pass",
      rubricScores: { c1: 6, c2: 5 },
      feedback: "Add the assembly point.",
    });
    expect(failed.json().submission).toMatchObject({ status: "failed", points: 11, maxPoints: 20 });
    expect(
      (await call("POST", `/v1/submissions/${mine.id}/grade`, owner.token, { decision: "pass" })).json().error,
    ).toBe("submission_graded");

    const second = (
      await call("POST", `/v1/learning-objects/${item.id}/submissions`, learner.token, {
        text: "Stairs A and B, then the car park.",
      })
    ).json().submission;
    expect(second.attempt).toBe(2);
    const passed = await call("POST", `/v1/submissions/${second.id}/grade`, owner.token, {
      decision: "pass",
      rubricScores: { c1: 9, c2: 8 },
    });
    expect(passed.json().submission).toMatchObject({ status: "passed", points: 17 });
    const [done] = await ctx.services.sql<
      { status: string }[]
    >`select status from lo_progress where learning_object_id = ${item.id} and user_id = ${learner.user.id}`;
    expect(done?.status).toBe("completed");
    const history = (await call("GET", `/v1/learning-objects/${item.id}/submissions`, learner.token)).json()
      .submissions as SubmissionView[];
    expect(history.map((s) => [s.attempt, s.status])).toEqual([
      [2, "passed"],
      [1, "failed"],
    ]);
    expect(history[1]!.feedback).toBe("Add the assembly point.");
  });

  it("keeps submissions to the course's trainers and the organisation", async () => {
    const { owner, learner, item } = await assignmentCourse({
      instructions: "Short answer",
      allowText: true,
      allowFile: false,
    });
    const sub = (
      await call("POST", `/v1/learning-objects/${item.id}/submissions`, learner.token, { text: "Answer" })
    ).json().submission;
    // A trainer who did not make the course does not see it; another organisation neither.
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect(
      ((await call("GET", "/v1/assignments/queue", trainer.token)).json().submissions as SubmissionView[]).some(
        (s) => s.id === sub.id,
      ),
    ).toBe(false);
    expect(
      (await call("POST", `/v1/submissions/${sub.id}/grade`, trainer.token, { decision: "pass" })).statusCode,
    ).toBe(404);
    const stranger = await signup(ctx.app);
    expect(
      (await call("POST", `/v1/submissions/${sub.id}/grade`, stranger.token, { decision: "pass" })).statusCode,
    ).toBe(404);
    // Without a rubric the trainer decides; returning asks for changes.
    const returned = await call("POST", `/v1/submissions/${sub.id}/grade`, owner.token, {
      decision: "return",
      feedback: "Please explain more.",
    });
    expect(returned.json().submission).toMatchObject({ status: "returned", points: null });
    expect(
      (await call("POST", `/v1/learning-objects/${item.id}/submissions`, learner.token, { text: "Longer answer" }))
        .statusCode,
    ).toBe(201);
  });
});
