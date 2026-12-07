import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LearnerNote, MyNote } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });
const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text, marks: [{ type: "bold" }] }] }],
});

describe("learner notes", () => {
  it("belong to their author, in course order, and are encrypted at rest", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, trainer.token);
    // Not before the course is open to them.
    expect(
      (await call("POST", "/v1/notes", ana.token, { learningObjectId: lo.id, doc: doc("Too early") })).statusCode,
    ).toBe(404);
    await call("POST", `/v1/courses/${course.id}/publish`, trainer.token, {});

    const later = await call("POST", "/v1/notes", ana.token, {
      learningObjectId: lo.id,
      positionMs: 90_000,
      doc: doc("NodePort opens a port"),
    });
    expect(later.statusCode).toBe(201);
    const first = (
      await call("POST", "/v1/notes", ana.token, {
        learningObjectId: lo.id,
        positionMs: 5_000,
        doc: doc("ClusterIP is internal"),
      })
    ).json().note as LearnerNote;
    expect(first).toMatchObject({
      courseId: course.id,
      learningObjectId: lo.id,
      learningObjectTitle: lo.title,
      positionMs: 5_000,
      slide: null,
    });
    expect(
      (await call("POST", "/v1/notes", ana.token, { learningObjectId: lo.id, doc: { type: "paragraph" } })).statusCode,
    ).toBe(400);

    const list = (await call("GET", `/v1/courses/${course.id}/notes`, ana.token)).json().notes as LearnerNote[];
    expect(list.map((n) => n.positionMs)).toEqual([5_000, 90_000]);
    expect(list[0]!.doc).toEqual(doc("ClusterIP is internal"));

    const [stored] = await ctx.services.sql<{ doc: unknown }[]>`select doc from learner_notes where id = ${first.id}`;
    expect(JSON.stringify(stored!.doc)).not.toContain("ClusterIP");

    // Others neither see nor change them.
    expect((await call("GET", `/v1/courses/${course.id}/notes`, ben.token)).json().notes).toEqual([]);
    expect((await call("GET", `/v1/courses/${course.id}/notes`, trainer.token)).json().notes).toEqual([]);
    expect((await call("PATCH", `/v1/notes/${first.id}`, ben.token, { doc: doc("Mine now") })).statusCode).toBe(404);
    expect((await call("DELETE", `/v1/notes/${first.id}`, ben.token)).statusCode).toBe(404);

    const edited = (
      await call("PATCH", `/v1/notes/${first.id}`, ana.token, { doc: doc("ClusterIP: only inside the cluster") })
    ).json().note as LearnerNote;
    expect(edited.doc).toEqual(doc("ClusterIP: only inside the cluster"));
    expect((await call("DELETE", `/v1/notes/${first.id}`, ana.token)).statusCode).toBe(200);
    expect((await call("GET", `/v1/courses/${course.id}/notes`, ana.token)).json().notes).toHaveLength(1);
  });

  it("are all listed together, course by course, for their author only", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const a = await draftCourse(ctx.app, trainer.token, "Course A");
    const b = await draftCourse(ctx.app, trainer.token, "Course B");
    for (const c of [a, b]) await call("POST", `/v1/courses/${c.course.id}/publish`, trainer.token, {});
    await call("POST", "/v1/notes", ana.token, { learningObjectId: a.lo.id, doc: doc("From course A") });
    await call("POST", "/v1/notes", ana.token, { learningObjectId: b.lo.id, slide: 2, doc: doc("From course B") });

    const mine = (await call("GET", "/v1/me/notes", ana.token)).json().notes as MyNote[];
    expect(mine).toHaveLength(2);
    expect(mine.map((n) => n.courseId).sort()).toEqual([a.course.id, b.course.id].sort());
    const fromB = mine.find((n) => n.courseId === b.course.id)!;
    expect(fromB).toMatchObject({ courseTitle: b.course.title, learningObjectTitle: b.lo.title, slide: 2 });
    expect(fromB.doc).toEqual(doc("From course B"));

    expect((await call("GET", "/v1/me/notes", ben.token)).json().notes).toEqual([]);
    expect((await call("GET", "/v1/me/notes", trainer.token)).json().notes).toEqual([]);
  });
});
