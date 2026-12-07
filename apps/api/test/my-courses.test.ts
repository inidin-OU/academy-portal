import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MyCourse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

describe("my courses", () => {
  it("splits my courses into in progress, finished and an archive of those no longer open", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const publish = async (title: string) => {
      const c = await draftCourse(ctx.app, trainer.token, title);
      await call(trainer, "POST", `/v1/courses/${c.course.id}/publish`);
      return c;
    };
    const finished = await publish("Finished");
    const started = await publish("Started");
    const untouched = await publish("Untouched");
    const withdrawn = await publish("Withdrawn");
    await call(trainer, "PATCH", `/v1/courses/${withdrawn.course.id}/settings`, { access: "restricted" });
    await call(trainer, "POST", `/v1/courses/${withdrawn.course.id}/assign`, { userIds: [ana.user.id] });

    await call(ana, "PUT", `/v1/learning-objects/${finished.lo.id}/progress`, { completed: true });
    await call(ana, "PUT", `/v1/learning-objects/${started.lo.id}/progress`, { positionMs: 30_000 });
    await call(ana, "PUT", `/v1/learning-objects/${withdrawn.lo.id}/progress`, { positionMs: 10_000 });
    await call(ana, "POST", "/v1/notes", {
      learningObjectId: withdrawn.lo.id,
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Keep" }] }] },
    });
    // The assignment ends: the course leaves her list of open courses, but not her archive.
    expect(
      (await call(trainer, "DELETE", `/v1/courses/${withdrawn.course.id}/assign/people/${ana.user.id}`)).statusCode,
    ).toBe(200);

    const mine = (await call(ana, "GET", "/v1/me/courses")).json().courses as MyCourse[];
    const by = (id: string) => mine.find((c) => c.course.id === id);
    expect(by(finished.course.id)).toMatchObject({ state: "done", percent: 100, nextLearningObjectId: null });
    expect(by(finished.course.id)!.completedAt).not.toBeNull();
    expect(by(started.course.id)).toMatchObject({
      state: "active",
      percent: 0,
      nextLearningObjectId: started.lo.id,
      completedAt: null,
    });
    expect(by(started.course.id)!.lastActivityAt).not.toBeNull();
    expect(by(untouched.course.id)).toMatchObject({ state: "active", percent: 0, lastActivityAt: null, notes: 0 });
    expect(by(withdrawn.course.id)).toMatchObject({ state: "archived", nextLearningObjectId: null, notes: 1 });
    expect(mine).toHaveLength(4);

    // Someone who never worked in the withdrawn course doesn't see it at all.
    const ben = await addUser(ctx.app, owner, "student");
    const theirs = (await call(ben, "GET", "/v1/me/courses")).json().courses as MyCourse[];
    expect(theirs.map((c) => c.course.id).sort()).toEqual(
      [finished.course.id, started.course.id, untouched.course.id].sort(),
    );
  });
});
