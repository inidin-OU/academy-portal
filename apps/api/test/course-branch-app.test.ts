import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseDetail, CoursePackagePage, MyCourse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

// Deep dives and choices for the learning app (ADR 0559): older apps keep what they knew – the main path's next
// lesson, the same answers for a course without branches, the same package – and a newer app asks for more.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const reading = async (author: AuthResponse, moduleId: string, title: string) =>
  (
    await call(author, "POST", `/v1/modules/${moduleId}/learning-objects`, {
      type: "reading",
      title,
      content: { body: `Text of ${title}` },
    })
  ).json().learningObject as { id: string };
const done = (u: AuthResponse, id: string) =>
  call(u, "PUT", `/v1/learning-objects/${id}/progress`, { completed: true });

/** A course (open to the organisation): main path a1, a2; with `branches`, a deep dive D (d1) and a choice W1/W2. */
async function setup(branches: boolean) {
  const author = await signup(ctx.app);
  const learner = await addUser(ctx.app, author, "student");
  const c = (await call(author, "POST", "/v1/courses", { title: "App-Kurs", summary: "" })).json().course as {
    id: string;
  };
  const m = (await call(author, "POST", `/v1/courses/${c.id}/modules`, { title: "M" })).json().module as {
    id: string;
  };
  const a1 = await reading(author, m.id, "a1");
  const a2 = await reading(author, m.id, "a2");
  const ids: Record<string, string> = {};
  if (branches) {
    for (const body of [
      { kind: "deepening", anchorModuleId: m.id, ways: [{ title: "D" }] },
      { kind: "choice", title: "Wahl", minCount: 1, anchorModuleId: m.id, ways: [{ title: "W1" }, { title: "W2" }] },
    ])
      expect((await call(author, "POST", `/v1/courses/${c.id}/branch-points`, body)).statusCode).toBe(201);
    const points = ((await call(author, "GET", `/v1/courses/${c.id}`)).json().course as CourseDetail).branchPoints!;
    for (const p of points)
      for (const w of p.ways) {
        ids[w.title] = w.id;
        ids[`${w.title}:point`] = p.id;
        ids[`${w.title}:lesson`] = (await reading(author, w.id, `${w.title.toLowerCase()}1`)).id;
      }
  }
  expect((await call(author, "POST", `/v1/courses/${c.id}/publish`, {})).statusCode).toBeLessThan(300);
  return { author, learner, c, a1, a2, ids };
}

const progressOf = async (u: AuthResponse, courseId: string) =>
  (await call(u, "GET", `/v1/courses/${courseId}/progress`)).json().progress as Record<string, unknown>;
const mine = async (u: AuthResponse, courseId: string) =>
  ((await call(u, "GET", "/v1/me/courses")).json().courses as MyCourse[]).find((x) => x.course.id === courseId)!;
const packagePage = async (u: AuthResponse, courseId: string, query = "") =>
  (await call(u, "GET", `/v1/courses/${courseId}/package${query}`)).json() as CoursePackagePage;

describe("deep dives and choices for the learning app", () => {
  it("answers a course without branches exactly as before", async () => {
    const { learner, c, a1, a2 } = await setup(false);
    await done(learner, a1.id);
    const progress = await progressOf(learner, c.id);
    expect(JSON.stringify(progress)).toBe(
      JSON.stringify({
        courseId: c.id,
        completedLearningObjectIds: [a1.id],
        positions: {},
        nextLearningObjectId: a2.id,
        percentComplete: 50,
      }),
    );
    expect(Object.keys(await mine(learner, c.id)).sort()).toEqual([
      "completedAt",
      "course",
      "lastActivityAt",
      "nextLearningObjectId",
      "notes",
      "percent",
      "state",
    ]);
    const page = await packagePage(learner, c.id);
    // Since deep dives exist the outline has an empty list of them; older apps ignore fields they don't know.
    expect((page.course as CourseDetail).branchPoints ?? []).toEqual([]);
    expect(page.lessons.map((l) => Object.keys(l).sort())).toEqual([
      ["learningObject", "moduleId"],
      ["learningObject", "moduleId"],
    ]);
  });

  it("keeps the next lesson on the main path, and names a way still open of a choice as the next step", async () => {
    const { learner, c, a1, a2, ids } = await setup(true);
    const first = await progressOf(learner, c.id);
    expect([first.nextLearningObjectId, first.nextStep]).toEqual([a1.id, { learningObjectId: a1.id }]);
    await done(learner, a1.id);
    await done(learner, a2.id);
    // The main path is done; the choice is still open: 2 of 3 that count.
    const open = await progressOf(learner, c.id);
    expect(open).toMatchObject({
      nextLearningObjectId: null,
      percentComplete: 67,
      nextStep: { learningObjectId: ids["W1:lesson"], wayId: ids.W1, branchPointId: ids["W1:point"] },
    });
    const listed = await mine(learner, c.id);
    expect([listed.nextLearningObjectId, listed.nextStep]).toEqual([
      null,
      { learningObjectId: ids["W1:lesson"], wayId: ids.W1, branchPointId: ids["W1:point"] },
    ]);
    // A chosen way is the next step; deep dives never are.
    await call(learner, "PUT", `/v1/courses/${c.id}/ways/${ids.W2}/choice`, { chosen: true });
    expect((await progressOf(learner, c.id)).nextStep).toEqual({
      learningObjectId: ids["W2:lesson"],
      wayId: ids.W2,
      branchPointId: ids["W2:point"],
    });
    await done(learner, ids["W2:lesson"]!);
    const finished = await progressOf(learner, c.id);
    expect([finished.nextLearningObjectId, finished.nextStep, finished.percentComplete]).toEqual([null, null, 100]);
    expect((await mine(learner, c.id)).nextStep).toBeNull();
  });

  it("packs the lessons of deep dives and ways only when asked, with their way, and in another etag", async () => {
    const { learner, c, a1, a2, ids } = await setup(true);
    const plain = await packagePage(learner, c.id);
    expect(plain.lessons.map((l) => l.learningObject.id)).toEqual([a1.id, a2.id]);
    // The outline names the ways without their content.
    const outline = plain.course as CourseDetail;
    const way = outline.branchPoints!.flatMap((p) => p.ways).find((w) => w.id === ids.W1)!;
    expect(way.learningObjects[0]).toMatchObject({ id: ids["W1:lesson"], offline: true });
    expect(way.learningObjects[0]).not.toHaveProperty("content");
    const full = await packagePage(learner, c.id, "?branches=1");
    expect(full.etag).not.toBe(plain.etag);
    expect(full.lessons.map((l) => l.learningObject.id)).toEqual([
      a1.id,
      a2.id,
      ids["D:lesson"],
      ids["W1:lesson"],
      ids["W2:lesson"],
    ]);
    expect(full.lessons[3]).toMatchObject({ moduleId: ids.W1, wayId: ids.W1, branchPointId: ids["W1:point"] });
    expect(full.lessons[3]!.learningObject.content).toMatchObject({ body: "Text of w11" });
    // Each package's etag says unchanged only for itself.
    expect((await packagePage(learner, c.id, `?branches=1&since=${full.etag}`)).unchanged).toBe(true);
    expect((await packagePage(learner, c.id, `?since=${full.etag}`)).unchanged).toBeUndefined();
  });
});
