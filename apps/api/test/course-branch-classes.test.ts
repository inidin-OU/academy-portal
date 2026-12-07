import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, ClassBranchWay, CourseDetail } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

// Deep dives and ways switched per class (ADR 0559, per class): who reaches the course only through a class that
// switched a way off doesn't see it, can't learn it, and isn't asked for it; a choice keeps at least the number of
// ways it asks for on.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

async function lesson(author: AuthResponse, moduleId: string, title: string) {
  return (
    await call(author, "POST", `/v1/modules/${moduleId}/learning-objects`, {
      type: "reading",
      title,
      content: { body: title },
    })
  ).json().learningObject as { id: string };
}

/** A restricted course: main [a1], a deep dive D [d1], a choice 1 of 2: W1 [w1], W2 [w2]; classes X and Y have it. */
async function setup() {
  const author = await signup(ctx.app);
  const inX = await addUser(ctx.app, author, "student");
  const inY = await addUser(ctx.app, author, "student");
  const inBoth = await addUser(ctx.app, author, "student");
  const c = (await call(author, "POST", "/v1/courses", { title: "Klassenkurs", summary: "" })).json().course as {
    id: string;
  };
  const m = (await call(author, "POST", `/v1/courses/${c.id}/modules`, { title: "M" })).json().module as { id: string };
  const a1 = await lesson(author, m.id, "a1");
  await call(author, "POST", `/v1/courses/${c.id}/branch-points`, {
    kind: "deepening",
    anchorModuleId: m.id,
    ways: [{ title: "D" }],
  });
  await call(author, "POST", `/v1/courses/${c.id}/branch-points`, {
    kind: "choice",
    anchorModuleId: m.id,
    minCount: 1,
    ways: [{ title: "W1" }, { title: "W2" }],
  });
  const points = ((await call(author, "GET", `/v1/courses/${c.id}`)).json().course as CourseDetail).branchPoints!;
  const [D, W1, W2] = [points[0]!.ways[0]!, points[1]!.ways[0]!, points[1]!.ways[1]!];
  const [d1, w1, w2] = [
    await lesson(author, D.id, "d1"),
    await lesson(author, W1.id, "w1"),
    await lesson(author, W2.id, "w2"),
  ];
  await call(author, "POST", `/v1/courses/${c.id}/publish`, {});
  await call(author, "PATCH", `/v1/courses/${c.id}/settings`, { access: "restricted" });
  const klass = async (name: string, people: AuthResponse[]) => {
    const k = (await call(author, "POST", "/v1/classes", { name })).json().class as { id: string };
    await call(author, "POST", `/v1/classes/${k.id}/members`, { userIds: people.map((p) => p.user.id) });
    await call(author, "POST", `/v1/courses/${c.id}/assign`, { classId: k.id });
    return k;
  };
  const X = await klass("X", [inX, inBoth]);
  const Y = await klass("Y", [inY, inBoth]);
  return { author, inX, inY, inBoth, c, a1, D, W1, W2, d1, w1, w2, X, Y };
}

const set = (u: AuthResponse, classId: string, courseId: string, moduleId: string, enabled: boolean) =>
  call(u, "PUT", `/v1/classes/${classId}/courses/${courseId}/branches`, { moduleId, enabled });
const waysSeen = async (u: AuthResponse, courseId: string) =>
  ((await call(u, "GET", `/v1/courses/${courseId}`)).json().course as CourseDetail).branchPoints!.flatMap((p) =>
    p.ways.map((w) => w.title),
  );
const completedAt = async (courseId: string, userId: string) =>
  (await sql()<{ at: Date | null }[]>`select course_completed_at(${courseId}, ${userId}) as at`)[0]!.at;

describe("deep dives and ways per class", () => {
  it("hides a deep dive switched off from the class, not from those who reach the course otherwise", async () => {
    const { author, inX, inY, inBoth, c, D, d1, X } = await setup();
    const r = await set(author, X.id, c.id, D.id, false);
    expect(r.statusCode, r.body).toBe(200);
    expect((r.json().ways as ClassBranchWay[]).find((w) => w.moduleId === D.id)).toMatchObject({ enabled: false });
    expect(await waysSeen(inX, c.id)).toEqual(["W1", "W2"]);
    expect((await call(inX, "PUT", `/v1/learning-objects/${d1.id}/progress`, { completed: true })).statusCode).toBe(
      404,
    );
    expect(await waysSeen(inY, c.id)).toEqual(["D", "W1", "W2"]);
    expect(await waysSeen(inBoth, c.id)).toEqual(["D", "W1", "W2"]);
    // Only trainers see where it is off: learners aren't told about other classes.
    expect((await call(inY, "GET", `/v1/courses/${c.id}`)).body).not.toContain("classesOff");
    const mine = ((await call(author, "GET", `/v1/courses/${c.id}`)).json().course as CourseDetail).branchPoints![0]!
      .ways[0]!;
    expect(mine.classesOff).toBe(1);
    expect((await set(author, X.id, c.id, D.id, true)).statusCode).toBe(200);
    expect(await waysSeen(inX, c.id)).toEqual(["D", "W1", "W2"]);
  });

  it("keeps a choice's number of ways on for each class, and counts completion with the ways the class has", async () => {
    const { author, inX, inY, c, a1, W1, W2, w1, w2, X } = await setup();
    expect((await set(author, X.id, c.id, W1.id, false)).statusCode).toBe(200);
    const refused = await set(author, X.id, c.id, W2.id, false);
    expect([refused.statusCode, refused.json().error]).toEqual([409, "choice_needs_ways"]);
    // The class can't be asked for two now: raising the course's number is refused.
    const point = ((await call(author, "GET", `/v1/courses/${c.id}`)).json().course as CourseDetail).branchPoints![1]!;
    const raise = await call(author, "PATCH", `/v1/branch-points/${point.id}`, { minCount: 2 });
    expect([raise.statusCode, raise.json().error]).toEqual([409, "choice_needs_ways"]);
    // X: W1 is not theirs to choose or learn; W2 completes the course.
    expect((await call(inX, "PUT", `/v1/courses/${c.id}/ways/${W1.id}/choice`, { chosen: true })).statusCode).toBe(404);
    expect((await call(inX, "PUT", `/v1/learning-objects/${w1.id}/progress`, { completed: true })).statusCode).toBe(
      404,
    );
    await call(inX, "PUT", `/v1/learning-objects/${a1.id}/progress`, { completed: true });
    expect(await completedAt(c.id, inX.user.id)).toBeNull();
    await call(inX, "PUT", `/v1/learning-objects/${w2.id}/progress`, { completed: true });
    expect(await completedAt(c.id, inX.user.id)).not.toBeNull();
    // Y keeps both ways; W1 completes it there.
    await call(inY, "PUT", `/v1/learning-objects/${a1.id}/progress`, { completed: true });
    await call(inY, "PUT", `/v1/learning-objects/${w1.id}/progress`, { completed: true });
    expect(await completedAt(c.id, inY.user.id)).not.toBeNull();
  });

  it("never lets a choice drop below its number when a way is deleted or moved onto the main path", async () => {
    const { author, c, W1, W2, X } = await setup();
    // For a class: X has W1 off, so W2 must stay.
    expect((await set(author, X.id, c.id, W1.id, false)).statusCode).toBe(200);
    const gone = await call(author, "DELETE", `/v1/modules/${W2.id}`);
    expect([gone.statusCode, gone.json().error]).toEqual([409, "choice_needs_ways"]);
    const moved = await call(author, "POST", `/v1/modules/${W2.id}/convert`, { to: "main" });
    expect([moved.statusCode, moved.json().error]).toEqual([409, "choice_needs_ways"]);
    // In all: the last way of a choice that asks for one stays; deleting the whole choice is the way.
    expect((await set(author, X.id, c.id, W1.id, true)).statusCode).toBe(200);
    expect((await call(author, "DELETE", `/v1/modules/${W1.id}`)).statusCode).toBe(204);
    const last = await call(author, "DELETE", `/v1/modules/${W2.id}`);
    expect([last.statusCode, last.json().error]).toEqual([409, "choice_needs_ways"]);
    const point = ((await call(author, "GET", `/v1/courses/${c.id}`)).json().course as CourseDetail).branchPoints!.find(
      (p) => p.kind === "choice",
    )!;
    expect(point.ways.map((w) => w.id)).toEqual([W2.id]);
  });

  it("is the class's trainers' to change: learners 403, another organisation 404, a course not assigned 404", async () => {
    const { author, inX, c, D, X } = await setup();
    expect((await set(inX, X.id, c.id, D.id, false)).statusCode).toBe(403);
    const stranger = await signup(ctx.app);
    expect((await set(stranger, X.id, c.id, D.id, false)).statusCode).toBe(404);
    expect((await call(stranger, "GET", `/v1/classes/${X.id}/courses/${c.id}/branches`)).statusCode).toBe(404);
    const other = (await call(author, "POST", "/v1/courses", { title: "Anderer", summary: "" })).json().course as {
      id: string;
    };
    expect((await set(author, X.id, other.id, D.id, false)).statusCode).toBe(404);
    const [rows] = await sql()<
      { n: number }[]
    >`select count(*)::int as n from class_branch_settings where class_id = ${X.id}`;
    expect(rows!.n).toBe(0);
  });
});
