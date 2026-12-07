import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseVersionView, MyTraining } from "@academy/contracts";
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

describe("course versions", () => {
  it("records a version when a changed course is published, keeps what each version held, and ties rounds to it", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, owner.token, "Fire safety");
    const first = (await call("POST", `/v1/courses/${course.id}/publish`, owner.token)).json();
    expect(first.version).toBe(1);
    // Published again without a change: no new version.
    expect((await call("POST", `/v1/courses/${course.id}/publish`, owner.token, {})).json().version).toBeNull();

    const team = (await call("POST", "/v1/teams", owner.token, { name: "Warehouse" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [ana.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, {
      courseId: course.id,
      kind: "mandatory",
      dueDays: 14,
    });
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ana.token, { completed: true });
    const [done] = (await call("GET", "/v1/me/trainings", ana.token)).json().trainings as MyTraining[];
    expect(done!.history[0]).toMatchObject({ status: "completed", courseVersion: 1, mixedVersions: false });

    // A change, published with a note and training again.
    expect(
      (await call("PATCH", `/v1/learning-objects/${lo.id}`, owner.token, { title: "Extinguishers 2026" })).statusCode,
    ).toBe(200);
    const second = (
      await call("POST", `/v1/courses/${course.id}/publish`, owner.token, {
        changeNote: "2026 rules",
        retrain: true,
        retrainDueDays: 7,
      })
    ).json();
    expect(second).toMatchObject({ version: 2, retrained: 1 });
    const versions = (await call("GET", `/v1/courses/${course.id}/versions`, owner.token)).json()
      .versions as CourseVersionView[];
    expect(versions.map((v) => [v.number, v.changeNote, v.retrain])).toEqual([
      [2, "2026 rules", true],
      [1, "", false],
    ]);
    const v1 = (await call("GET", `/v1/courses/${course.id}/versions/1`, owner.token)).json().version;
    expect(v1.snapshot.modules[0].learningObjects[0].title).toBe("ClusterIP vs NodePort");
    const v2 = (await call("GET", `/v1/courses/${course.id}/versions/2`, owner.token)).json().version;
    expect(v2.snapshot.modules[0].learningObjects[0].title).toBe("Extinguishers 2026");

    // Ana trains again: a new open round due in 7 days, the course starts over for her.
    const [again] = (await call("GET", "/v1/me/trainings", ana.token)).json().trainings as MyTraining[];
    expect(again!.state).toBe("open");
    expect(new Date(again!.dueAt!).getTime() - Date.now()).toBeLessThan(7.1 * 86400_000);
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ana.token, { completed: true });
    const [renewed] = (await call("GET", "/v1/me/trainings", ana.token)).json().trainings as MyTraining[];
    expect(renewed!.history[0]).toMatchObject({ status: "completed", courseVersion: 2, mixedVersions: false });
    expect(renewed!.history[1]).toMatchObject({ courseVersion: 1 });

    // Learners and other organisations do not see versions.
    expect((await call("GET", `/v1/courses/${course.id}/versions`, ana.token)).statusCode).toBe(403);
    const other = await signup(ctx.app);
    expect((await call("GET", `/v1/courses/${course.id}/versions`, other.token)).statusCode).toBe(404);
  });

  it("marks a round whose learning came from more than one version", async () => {
    const owner = await signup(ctx.app);
    const ben = await addUser(ctx.app, owner, "student");
    const { course, module, lo } = await draftCourse(ctx.app, owner.token, "First aid");
    const second = (
      await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
        type: "video",
        title: "Recovery position",
        durationSeconds: 60,
        skillTags: [],
      })
    ).json().learningObject;
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Shop floor" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [ben.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ben.token, { completed: true });
    // A new version without training again: what Ben did so far carries over.
    await call("PATCH", `/v1/learning-objects/${second.id}`, owner.token, { title: "Recovery position (2026)" });
    expect(
      (await call("POST", `/v1/courses/${course.id}/publish`, owner.token, { changeNote: "wording" })).json(),
    ).toMatchObject({ version: 2, retrained: 0 });
    await call("PUT", `/v1/learning-objects/${second.id}/progress`, ben.token, { completed: true });
    const [done] = (await call("GET", "/v1/me/trainings", ben.token)).json().trainings as MyTraining[];
    expect(done!.history[0]).toMatchObject({ status: "completed", courseVersion: 2, mixedVersions: true });
  });

  it("ties learning on changed but unpublished content to an automatic version of that content", async () => {
    const owner = await signup(ctx.app);
    const cleo = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, owner.token, "Ladders");
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Yard" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [cleo.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    // Edited after publishing, not published again: what Cleo learns is the edited content.
    await call("PATCH", `/v1/learning-objects/${lo.id}`, owner.token, { title: "Ladders, checked yearly" });
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, cleo.token, { completed: true });
    const [done] = (await call("GET", "/v1/me/trainings", cleo.token)).json().trainings as MyTraining[];
    expect(done!.history[0]).toMatchObject({ courseVersion: 2, mixedVersions: false, versionUnknown: false });
    const versions = (await call("GET", `/v1/courses/${course.id}/versions`, owner.token)).json()
      .versions as CourseVersionView[];
    expect(versions[0]).toMatchObject({ number: 2, automatic: true });
    const v2 = (await call("GET", `/v1/courses/${course.id}/versions/2`, owner.token)).json().version;
    expect(v2.snapshot.modules[0].learningObjects[0].title).toBe("Ladders, checked yearly");
  });

  it("marks learning from before versions as unknown, and keeps objects a version holds", async () => {
    const owner = await signup(ctx.app);
    const dan = await addUser(ctx.app, owner, "student");
    const { course, module, lo } = await draftCourse(ctx.app, owner.token, "Forklifts");
    const board = (await call("POST", "/v1/whiteboards", owner.token, { title: "Yard plan" })).json().whiteboard;
    const item = (
      await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
        type: "whiteboard",
        title: "Plan",
        durationSeconds: 60,
        skillTags: [],
        content: { whiteboardId: board.id },
      })
    ).json().learningObject;
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    const team = (await call("POST", "/v1/teams", owner.token, { name: "Drivers" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [dan.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    // Progress from before versions existed has no version.
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, dan.token, { completed: true });
    await ctx.services
      .sql`update lo_progress set course_version_id = null where learning_object_id = ${lo.id} and user_id = ${dan.user.id}`;
    await call("PUT", `/v1/learning-objects/${item.id}/progress`, dan.token, { completed: true });
    const [done] = (await call("GET", "/v1/me/trainings", dan.token)).json().trainings as MyTraining[];
    expect(done!.history[0]).toMatchObject({
      status: "completed",
      courseVersion: 1,
      mixedVersions: false,
      versionUnknown: true,
    });
    // The whiteboard is in version 1: removed from the course, it is still kept.
    expect((await call("DELETE", `/v1/learning-objects/${item.id}`, owner.token)).statusCode).toBeLessThan(300);
    const removed = await call("DELETE", `/v1/whiteboards/${board.id}`, owner.token);
    expect(removed.statusCode).toBe(409);
    expect(removed.json().error).toBe("in_course_version");
  });
});
