import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseDetail } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

// The studio's routes for deep dives and choices (ADR 0559): where a branch may hang, what a deep dive and a choice
// may hold, and moving a module on or off the main path, with whose completion that changes.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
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

async function course() {
  const author = await signup(ctx.app);
  const learner = await addUser(ctx.app, author, "student");
  const c = (await call(author, "POST", "/v1/courses", { title: "Wege", summary: "" })).json().course as { id: string };
  const A = await module(author, c.id, "A", ["a1", "a2"]);
  const B = await module(author, c.id, "B", ["b1"]);
  await call(author, "POST", `/v1/courses/${c.id}/publish`, {});
  return { author, learner, c, A, B };
}

const detail = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/courses/${id}`)).json().course as CourseDetail;

describe("the studio's deep dives and choices", () => {
  it("adds a deep dive after a lesson and a choice at the end of a module", async () => {
    const { author, c, A } = await course();
    const deep = await call(author, "POST", `/v1/courses/${c.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: A.id,
      anchorLearningObjectId: A.los[0]!.id,
      ways: [{ title: "Zeichensätze", teaser: "Warum Umlaute kaputtgehen" }],
    });
    expect(deep.statusCode).toBe(201);
    const choice = await call(author, "POST", `/v1/courses/${c.id}/branch-points`, {
      kind: "choice",
      anchorModuleId: A.id,
      title: "Ihre Sprache",
      minCount: 1,
      ways: [{ title: "Python" }, { title: "Java" }],
    });
    expect(choice.statusCode).toBe(201);
    const view = await detail(author, c.id);
    expect(view.modules.map((m) => m.title)).toEqual(["A", "B"]);
    expect(view.branchPoints!.map((p) => [p.kind, p.title, p.ways.map((w) => w.title)])).toEqual([
      ["deepening", "", ["Zeichensätze"]],
      ["choice", "Ihre Sprache", ["Python", "Java"]],
    ]);
    expect(view.branchPoints![0]!.ways[0]!.teaser).toBe("Warum Umlaute kaputtgehen");

    // A choice takes another way, a deep dive does not.
    const pointId = choice.json().branchPointId as string;
    expect((await call(author, "POST", `/v1/branch-points/${pointId}/ways`, { title: "Go" })).statusCode).toBe(201);
    const more = await call(author, "POST", `/v1/branch-points/${deep.json().branchPointId}/ways`, { title: "X" });
    expect(more.statusCode).toBe(409);
    expect(more.json().error).toBe("deepening_has_way");
  });

  it("refuses an anchor off the main path and shapes that don't fit", async () => {
    const { author, learner, c, A, B } = await course();
    const post = (body: object) => call(author, "POST", `/v1/courses/${c.id}/branch-points`, body);
    const way = [{ title: "W" }];
    // The lesson of another module.
    const wrong = await post({
      kind: "deepening",
      anchorModuleId: A.id,
      anchorLearningObjectId: B.los[0]!.id,
      ways: way,
    });
    expect(wrong.json().error).toBe("anchor_not_in_module");
    // A module of another course.
    const other = await signup(ctx.app);
    const elsewhere = (await call(other, "POST", "/v1/courses", { title: "Other course", summary: "" })).json().course;
    const foreign = await module(other, elsewhere.id, "F", []);
    expect((await post({ kind: "deepening", anchorModuleId: foreign.id, ways: way })).statusCode).toBe(400);
    // A way is no anchor.
    const deep = (await post({ kind: "deepening", anchorModuleId: A.id, ways: way })).json().branchPointId;
    const wayId = (await detail(author, c.id)).branchPoints!.find((p) => p.id === deep)!.ways[0]!.id;
    expect((await post({ kind: "deepening", anchorModuleId: wayId, ways: way })).json().error).toBe(
      "anchor_not_main_path",
    );
    // A deep dive has one way, a choice two or more.
    expect((await post({ kind: "deepening", anchorModuleId: A.id, ways: [...way, ...way] })).statusCode).toBe(400);
    expect((await post({ kind: "choice", anchorModuleId: A.id, ways: way })).statusCode).toBe(400);
    // Only a way has an invitation; only a choice a count.
    expect((await call(author, "PATCH", `/v1/modules/${A.id}`, { teaser: "x" })).json().error).toBe("not_a_way");
    expect((await call(author, "PATCH", `/v1/modules/${wayId}`, { teaser: "Neu", recommended: true })).statusCode).toBe(
      200,
    );
    expect((await call(author, "PATCH", `/v1/branch-points/${deep}`, { minCount: 2 })).json().error).toBe(
      "not_a_choice",
    );
    // Learners build nothing.
    expect(
      (
        await call(learner, "POST", `/v1/courses/${c.id}/branch-points`, {
          kind: "deepening",
          anchorModuleId: A.id,
          ways: way,
        })
      ).statusCode,
    ).toBe(403);
    const v = await detail(author, c.id);
    expect(v.branchPoints![0]!.ways[0]).toMatchObject({ teaser: "Neu", recommended: true });
  });

  it("moves a branch point, and deleting it sends its ways to the trash", async () => {
    const { author, c, A, B } = await course();
    const deep = (
      await call(author, "POST", `/v1/courses/${c.id}/branch-points`, {
        kind: "deepening",
        anchorModuleId: A.id,
        ways: [{ title: "W" }],
      })
    ).json().branchPointId;
    expect(
      (
        await call(author, "PATCH", `/v1/branch-points/${deep}`, {
          anchorModuleId: B.id,
          anchorLearningObjectId: B.los[0]!.id,
        })
      ).statusCode,
    ).toBe(200);
    expect((await detail(author, c.id)).branchPoints![0]!.anchor).toEqual({
      moduleId: B.id,
      learningObjectId: B.los[0]!.id,
    });
    expect((await call(author, "DELETE", `/v1/branch-points/${deep}`)).statusCode).toBe(204);
    expect((await detail(author, c.id)).branchPoints).toEqual([]);
    const trash = (await call(author, "GET", "/v1/me/trash")).json().items as { kind: string; title: string }[];
    expect(trash.filter((t) => t.kind === "course_module").map((t) => t.title)).toEqual([
      expect.stringMatching(/^W · /),
    ]);
  });

  it("moves a module off and back onto the main path, counting whose completion changes first", async () => {
    const { author, learner, c, A, B } = await course();
    for (const lo of A.los) await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
    const convert = (id: string, body: object) => call(author, "POST", `/v1/modules/${id}/convert`, body);

    // B off the main path: the learner who finished A has finished the course then.
    const dry = await convert(B.id, { to: "deepening", anchorModuleId: A.id, dryRun: true });
    expect(dry.json()).toEqual({ applied: false, learnersWithProgress: 1, completionGained: 1, completionLost: 0 });
    expect((await detail(author, c.id)).modules.map((m) => m.id)).toEqual([A.id, B.id]);
    expect((await convert(B.id, { to: "deepening", anchorModuleId: A.id })).json()).toMatchObject({
      applied: true,
      completionGained: 1,
    });
    let view = await detail(author, c.id);
    expect(view.modules.map((m) => m.id)).toEqual([A.id]);
    expect(view.branchPoints![0]!.ways.map((w) => w.id)).toEqual([B.id]);

    // A module that others branch off stays on the main path.
    expect((await convert(A.id, { to: "deepening", anchorModuleId: A.id })).statusCode).toBe(400);

    // Back onto the main path, after A: the completion goes again.
    expect((await convert(B.id, { to: "main", dryRun: true })).json()).toMatchObject({
      completionLost: 1,
      applied: false,
    });
    expect((await convert(B.id, { to: "main" })).json()).toMatchObject({ completionLost: 1, applied: true });
    view = await detail(author, c.id);
    expect(view.modules.map((m) => m.id)).toEqual([A.id, B.id]);
    expect(view.branchPoints).toEqual([]);
    expect((await convert(B.id, { to: "main" })).json().error).toBe("already_main_path");
  });

  it("lets nobody of another organisation see or change the branches: 404, nothing changed", async () => {
    const { author, c, A } = await course();
    const point = (
      await call(author, "POST", `/v1/courses/${c.id}/branch-points`, {
        kind: "choice",
        anchorModuleId: A.id,
        ways: [{ title: "P" }, { title: "J" }],
      })
    ).json().branchPointId as string;
    const wayId = (await detail(author, c.id)).branchPoints![0]!.ways[0]!.id;
    const stranger = await signup(ctx.app);
    const tries = [
      call(stranger, "POST", `/v1/courses/${c.id}/branch-points`, {
        kind: "deepening",
        anchorModuleId: A.id,
        ways: [{ title: "X" }],
      }),
      call(stranger, "PATCH", `/v1/branch-points/${point}`, { title: "taken" }),
      call(stranger, "POST", `/v1/branch-points/${point}/ways`, { title: "X" }),
      call(stranger, "DELETE", `/v1/branch-points/${point}`),
      call(stranger, "PATCH", `/v1/modules/${wayId}`, { teaser: "taken" }),
      call(stranger, "POST", `/v1/modules/${wayId}/convert`, { to: "main", dryRun: true }),
      call(stranger, "POST", `/v1/modules/${A.id}/convert`, { to: "deepening", anchorModuleId: A.id, dryRun: true }),
    ];
    for (const r of await Promise.all(tries)) expect(r.statusCode).toBe(404);
    const after = await detail(author, c.id);
    expect(after.branchPoints!.map((p) => [p.title, p.ways.map((w) => [w.title, w.teaser])])).toEqual([
      [
        "",
        [
          ["P", ""],
          ["J", ""],
        ],
      ],
    ]);
  });

  it("answers a dry run with numbers only, no names", async () => {
    const { author, learner, A, B } = await course();
    await call(learner, "PUT", `/v1/learning-objects/${A.los[0]!.id}/progress`, { completed: true });
    const dry = (
      await call(author, "POST", `/v1/modules/${B.id}/convert`, { to: "deepening", anchorModuleId: A.id, dryRun: true })
    ).json();
    expect(Object.keys(dry).sort()).toEqual(["applied", "completionGained", "completionLost", "learnersWithProgress"]);
    expect(JSON.stringify(dry)).not.toContain(learner.user.id);
  });

  it("keeps a module others branch off on the main path", async () => {
    const { author, c, A, B } = await course();
    await call(author, "POST", `/v1/courses/${c.id}/branch-points`, {
      kind: "deepening",
      anchorModuleId: A.id,
      ways: [{ title: "W" }],
    });
    const r = await call(author, "POST", `/v1/modules/${A.id}/convert`, { to: "deepening", anchorModuleId: B.id });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe("module_has_branches");
  });
});
