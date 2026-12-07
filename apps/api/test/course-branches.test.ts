import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseDetail, CourseProgress } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

// Deep dives and choices in a course (ADR 0559): the main path counts, a deep dive never does, and a choice
// counts with the ways a person chose or completed – k of N.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

async function module(author: AuthResponse, courseId: string, title: string, lessons: string[]) {
  const m = (await call(author, "POST", `/v1/courses/${courseId}/modules`, { title })).json().module as { id: string };
  const los: { id: string }[] = [];
  for (const t of lessons)
    los.push(
      (
        await call(author, "POST", `/v1/modules/${m.id}/learning-objects`, {
          type: "reading",
          title: t,
          content: { body: t },
        })
      ).json().learningObject,
    );
  return { id: m.id, los };
}

/** Makes a module a way of a new branch point, as the studio will (Bündel 2). */
async function branch(
  tenantId: string,
  courseId: string,
  kind: "deepening" | "choice",
  anchor: { moduleId: string; learningObjectId: string | null },
  ways: string[],
  minCount: number | null = null,
) {
  const [p] = await sql()<{ id: string }[]>`
    insert into course_branch_points (tenant_id, course_id, kind, anchor_module_id, anchor_learning_object_id, min_count, position)
    select ${tenantId}, ${courseId}, ${kind}, ${anchor.moduleId}, ${anchor.learningObjectId}, ${minCount},
      coalesce(max(position), 0) + 1 from course_branch_points where course_id = ${courseId}
    returning id`;
  for (const w of ways)
    await sql()`update course_modules set branch_point_id = ${p!.id}, teaser = ${"Deeper: " + w} where id = ${w}`;
  return p!.id;
}

/**
 * Main path: A [a1, a2], B [b1]. A deep dive after a1: D [d1 (a quiz)]. A choice at the end of A, 1 of 2:
 * C1 [c1], C2 [c2, c2b].
 */
async function branchedCourse() {
  const author = await signup(ctx.app);
  const learner = await addUser(ctx.app, author, "student");
  const course = (await call(author, "POST", "/v1/courses", { title: "Erste Hilfe", summary: "Wege" })).json()
    .course as { id: string };
  const A = await module(author, course.id, "A", ["a1", "a2"]);
  const D = await module(author, course.id, "D", []);
  const quiz = (
    await call(author, "POST", `/v1/modules/${D.id}/learning-objects`, {
      type: "quiz",
      title: "d1",
      content: {
        questions: [
          {
            id: "q1",
            prompt: "Which?",
            options: [
              { id: "a", text: "A" },
              { id: "b", text: "B" },
            ],
            correctOptionIds: ["a"],
            explanation: "Because a",
          },
        ],
        passThreshold: 0.5,
      },
    })
  ).json().learningObject as { id: string };
  const C1 = await module(author, course.id, "C1", ["c1"]);
  const C2 = await module(author, course.id, "C2", ["c2", "c2b"]);
  const B = await module(author, course.id, "B", ["b1"]);
  const tenantId = learner.user.tenantId;
  const deep = await branch(tenantId, course.id, "deepening", { moduleId: A.id, learningObjectId: A.los[0]!.id }, [
    D.id,
  ]);
  const choice = await branch(
    tenantId,
    course.id,
    "choice",
    { moduleId: A.id, learningObjectId: null },
    [C1.id, C2.id],
    1,
  );
  expect((await call(author, "POST", `/v1/courses/${course.id}/publish`, {})).statusCode).toBeLessThan(300);
  return { author, learner, tenantId, course, A, B, C1, C2, D, quiz, deep, choice };
}

const detail = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/courses/${id}`)).json().course as CourseDetail;
const progress = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/courses/${id}/progress`)).json().progress as CourseProgress;
const done = (u: AuthResponse, loId: string) =>
  call(u, "PUT", `/v1/learning-objects/${loId}/progress`, { completed: true });
const completedAt = async (courseId: string, userId: string) =>
  (await sql()<{ at: Date | null }[]>`select course_completed_at(${courseId}, ${userId}) as at`)[0]!.at;

describe("deep dives and choices in a course", () => {
  it("leaves a linear course as it was: snapshot, outline and progress", async () => {
    const author = await signup(ctx.app);
    const learner = await addUser(ctx.app, author, "student");
    const course = (await call(author, "POST", "/v1/courses", { title: "Linear", summary: "" })).json().course;
    const m = await module(author, course.id, "Only", ["x1", "x2"]);
    await call(author, "POST", `/v1/courses/${course.id}/publish`, {});
    const [snap] = await sql()<{ s: Record<string, unknown> }[]>`select course_snapshot(${course.id}) as s`;
    expect(Object.keys(snap!.s).sort()).toEqual(["modules", "summary", "title"]);
    expect(Object.keys((snap!.s.modules as object[])[0]!).sort()).toEqual([
      "id",
      "learningObjects",
      "position",
      "title",
    ]);
    const view = await detail(learner, course.id);
    expect(view.modules.map((x) => x.title)).toEqual(["Only"]);
    expect(view.branchPoints).toEqual([]);
    await done(learner, m.los[0]!.id);
    const p = await progress(learner, course.id);
    expect(p).toMatchObject({ percentComplete: 50, nextLearningObjectId: m.los[1]!.id });
    expect(p.branches).toBeUndefined();
  });

  it("shows the main path as modules and the ways apart, without answers for learners", async () => {
    const { learner, author, course, A, B, C1, C2, D, deep, choice } = await branchedCourse();
    const view = await detail(learner, course.id);
    expect(view.modules.map((m) => m.id)).toEqual([A.id, B.id]);
    expect(view.branchPoints!.map((p) => [p.id, p.kind, p.ways.map((w) => w.id)])).toEqual([
      [deep, "deepening", [D.id]],
      [choice, "choice", [C1.id, C2.id]],
    ]);
    expect(view.branchPoints![0]!.anchor).toEqual({ moduleId: A.id, learningObjectId: A.los[0]!.id });
    expect(view.branchPoints![1]!).toMatchObject({ minCount: 1, anchor: { moduleId: A.id, learningObjectId: null } });
    expect(view.branchPoints![0]!.ways[0]!.teaser).toBe(`Deeper: ${D.id}`);
    expect(JSON.stringify(view.branchPoints)).not.toMatch(/correctOptionIds|Because a/);
    expect(JSON.stringify((await detail(author, course.id)).branchPoints)).toMatch(/correctOptionIds/);
  });

  it("counts the main path and the way chosen, never the deep dive", async () => {
    const { learner, course, A, B, C1, C2, D, quiz } = await branchedCourse();
    // Before any choice the shortest way stands in: a1, a2, b1 and one lesson.
    expect(await progress(learner, course.id)).toMatchObject({
      percentComplete: 0,
      nextLearningObjectId: A.los[0]!.id,
    });
    for (const lo of [...A.los, ...B.los]) expect((await done(learner, lo.id)).statusCode).toBe(200);
    let p = await progress(learner, course.id);
    expect(p.percentComplete).toBe(75);
    // The open choice is what comes next: as the next step; the main path's next lesson stays for older apps.
    expect(p.nextLearningObjectId).toBeNull();
    expect(p.nextStep).toMatchObject({ learningObjectId: C1.los[0]!.id, wayId: C1.id });
    expect(await completedAt(course.id, learner.user.id)).toBeNull();

    // The deep dive changes nothing.
    const passed = await call(learner, "POST", `/v1/learning-objects/${quiz.id}/attempts`, { answers: { q1: ["a"] } });
    expect(passed.statusCode).toBe(201);
    p = await progress(learner, course.id);
    expect(p.percentComplete).toBe(75);
    expect(p.completedLearningObjectIds).toContain(quiz.id);
    expect(p.branches!.find((b) => b.completedWayIds.includes(D.id))).toBeTruthy();

    // Starting the long way chooses it: now it counts with both its lessons.
    await call(learner, "PUT", `/v1/learning-objects/${C2.los[0]!.id}/progress`, { positionMs: 0 });
    p = await progress(learner, course.id);
    expect(p.branches!.find((b) => b.chosenWayIds.length)!.chosenWayIds).toEqual([C2.id]);
    expect(p.percentComplete).toBe(60);
    expect(p.nextStep).toMatchObject({ learningObjectId: C2.los[0]!.id, wayId: C2.id });

    // One of two is full: switching means giving the first up.
    const full = await call(learner, "PUT", `/v1/courses/${course.id}/ways/${C1.id}/choice`, { chosen: true });
    expect(full.statusCode).toBe(409);
    expect(full.json().error).toBe("choice_full");
    expect(
      (await call(learner, "PUT", `/v1/courses/${course.id}/ways/${C2.id}/choice`, { chosen: false })).statusCode,
    ).toBe(200);
    expect(
      (await call(learner, "PUT", `/v1/courses/${course.id}/ways/${C1.id}/choice`, { chosen: true })).statusCode,
    ).toBe(200);
    // A deep dive is no choice.
    expect(
      (await call(learner, "PUT", `/v1/courses/${course.id}/ways/${D.id}/choice`, { chosen: true })).statusCode,
    ).toBe(404);

    await done(learner, C1.los[0]!.id);
    p = await progress(learner, course.id);
    expect(p).toMatchObject({ percentComplete: 100, nextLearningObjectId: null, nextStep: null });
    expect(await completedAt(course.id, learner.user.id)).not.toBeNull();
    const [mentoring] = await sql()<
      { v: number }[]
    >`select mentoring_course_progress(${course.id}, ${learner.user.id}) as v`;
    expect(mentoring!.v).toBe(100);
  });

  it("lets only people who may learn in the course choose, and only a way of that course", async () => {
    const { author, learner, course, C1 } = await branchedCourse();
    const choose = (u: AuthResponse, courseId: string, wayId: string) =>
      call(u, "PUT", `/v1/courses/${courseId}/ways/${wayId}/choice`, { chosen: true });
    // A way of another course of the same organisation, named under this course: not found.
    const other = (await call(author, "POST", "/v1/courses", { title: "Andere", summary: "" })).json().course;
    const X = await module(author, other.id, "X", ["x1"]);
    expect((await choose(learner, course.id, X.id)).statusCode).toBe(404);
    // Someone of another organisation sees neither the course nor its way.
    const stranger = await signup(ctx.app);
    expect((await choose(stranger, course.id, C1.id)).statusCode).toBe(404);
    // A course only for the people it is assigned to: a member without the assignment cannot choose.
    await sql()`update courses set access = 'restricted' where id = ${course.id}`;
    const outsider = await addUser(ctx.app, author, "student");
    expect((await choose(outsider, course.id, C1.id)).statusCode).toBe(404);
    const [n] = await sql()<{ n: number }[]>`
      select count(*)::int as n from course_branch_choices where module_id in (${X.id}, ${C1.id})`;
    expect(n!.n).toBe(0);
  });

  it("counts a way completed even when it was given up, and two of three when two are needed", async () => {
    const { learner, author, tenantId, course, A, B } = await branchedCourse();
    const X = await module(author, course.id, "X", ["x1"]);
    const Y = await module(author, course.id, "Y", ["y1"]);
    const Z = await module(author, course.id, "Z", ["z1"]);
    await branch(tenantId, course.id, "choice", { moduleId: B.id, learningObjectId: null }, [X.id, Y.id, Z.id], 2);
    for (const lo of [...A.los, ...B.los]) await done(learner, lo.id);
    await done(learner, X.los[0]!.id);
    await call(learner, "PUT", `/v1/courses/${course.id}/ways/${X.id}/choice`, { chosen: false });
    await done(learner, Z.los[0]!.id);
    // The first choice still waits for a way; the second has its two.
    expect(await completedAt(course.id, learner.user.id)).toBeNull();
    const p = await progress(learner, course.id);
    expect(p.branches!.at(-1)).toMatchObject({ completedWayIds: [X.id, Z.id] });
  });

  it("takes the ways along when the section they branch off goes to the trash, and back", async () => {
    const { author, course, A, C1, D } = await branchedCourse();
    expect((await call(author, "DELETE", `/v1/modules/${A.id}`)).statusCode).toBe(204);
    expect((await detail(author, course.id)).branchPoints).toEqual([]);
    const [marked] = await sql()<{ n: number }[]>`
      select count(*)::int as n from course_modules where id in (${D.id}, ${C1.id}) and trashed_at is not null`;
    expect(marked!.n).toBe(2);
    const [entry] = await sql()<{ id: string }[]>`select id from trash_items where item_id = ${A.id}`;
    expect((await call(author, "POST", `/v1/trash/${entry!.id}/restore`)).statusCode).toBe(200);
    const back = await detail(author, course.id);
    expect(back.branchPoints!.map((p) => p.ways.length)).toEqual([1, 2]);
    expect(back.branchPoints![1]!.ways.map((w) => w.learningObjects.length)).toEqual([1, 2]);
  });

  it("records the branch points in the course's version", async () => {
    const { course, deep } = await branchedCourse();
    const [snap] = await sql()<{ s: { branchPoints: { id: string }[]; modules: { branchPointId?: string }[] } }[]>`
      select course_snapshot(${course.id}) as s`;
    expect(snap!.s.branchPoints.map((p) => p.id)).toContain(deep);
    expect(snap!.s.modules.filter((m) => m.branchPointId)).toHaveLength(3);
  });
});
