import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { reindexCourse } from "../src/ai/knowledge.js";
import { withTenant } from "../src/db/client.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

const rect = (id: string, isDeleted = false) => ({
  id,
  type: "rectangle",
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  isDeleted,
  version: 1,
});

describe("whiteboards", () => {
  it("creates, lists, saves, renames and deletes a board", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");

    const created = await call(trainer, "POST", "/v1/whiteboards", { title: "  Netzwerk-Skizze " });
    expect(created.statusCode).toBe(201);
    const board = created.json().whiteboard;
    expect(board).toMatchObject({ title: "Netzwerk-Skizze", elementCount: 0, scene: { elements: [], files: {} } });
    expect(board.createdBy).toBeTruthy();

    // A scene as Excalidraw keeps it: keys inside stay as they are (camelCase), deleted elements are not counted.
    const scene = {
      elements: [rect("a"), rect("b"), rect("c", true)],
      appState: { viewBackgroundColor: "#ffffff", gridSize: 20 },
      files: { f1: { id: "f1", mimeType: "image/png", dataURL: "data:image/png;base64,iVBORw0KGgo=", created: 1 } },
    };
    const saved = await call(trainer, "PATCH", `/v1/whiteboards/${board.id}`, { scene });
    expect(saved.statusCode).toBe(200);
    // Saving answers with the summary only: the editor has the scene already.
    expect(saved.json().whiteboard).toMatchObject({ elementCount: 2, title: "Netzwerk-Skizze", usedIn: [] });
    expect(saved.json().whiteboard).not.toHaveProperty("scene");

    const renamed = await call(owner, "PATCH", `/v1/whiteboards/${board.id}`, { title: "Netzwerk" });
    expect(renamed.json().whiteboard).toMatchObject({ title: "Netzwerk", elementCount: 2 });

    const got = (await call(trainer, "GET", `/v1/whiteboards/${board.id}`)).json().whiteboard;
    expect(got.scene).toEqual(scene);

    const list = (await call(trainer, "GET", "/v1/whiteboards")).json().whiteboards;
    expect(list).toEqual([expect.objectContaining({ id: board.id, title: "Netzwerk", elementCount: 2 })]);
    expect(list[0]).not.toHaveProperty("scene");

    expect((await call(trainer, "PATCH", `/v1/whiteboards/${board.id}`, { title: "  " })).statusCode).toBe(400);
    expect(
      (await call(trainer, "PATCH", `/v1/whiteboards/${board.id}`, { scene: { elements: "nope" } })).statusCode,
    ).toBe(400);

    expect((await call(trainer, "DELETE", `/v1/whiteboards/${board.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "GET", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
    expect((await call(trainer, "DELETE", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
  });

  it("keeps boards from learners and from other organisations", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const board = (await call(owner, "POST", "/v1/whiteboards", { title: "Intern" })).json().whiteboard;

    expect((await call(learner, "GET", "/v1/whiteboards")).statusCode).toBe(403);
    // Not shown in any course: learners can't open it.
    expect((await call(learner, "GET", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
    expect((await call(learner, "POST", "/v1/whiteboards", { title: "x" })).statusCode).toBe(403);
    expect((await call(learner, "PATCH", `/v1/whiteboards/${board.id}`, { title: "x" })).statusCode).toBe(403);
    expect((await call(learner, "DELETE", `/v1/whiteboards/${board.id}`)).statusCode).toBe(403);

    const other = await signup(ctx.app);
    expect((await call(other, "GET", "/v1/whiteboards")).json().whiteboards).toEqual([]);
    expect((await call(other, "GET", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
    expect((await call(other, "PATCH", `/v1/whiteboards/${board.id}`, { title: "Gekapert" })).statusCode).toBe(404);
    expect((await call(other, "DELETE", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
    expect((await call(owner, "GET", `/v1/whiteboards/${board.id}`)).json().whiteboard.title).toBe("Intern");
  });

  it("shows a board to learners through a published course item, indexes its text, and protects it from deletion", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const board = (await call(owner, "POST", "/v1/whiteboards", { title: "Rettungskette" })).json().whiteboard;
    const text = (id: string, words: string) => ({
      id,
      type: "text",
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      text: words,
      originalText: words,
      isDeleted: false,
      version: 1,
    });
    const scene = {
      elements: [text("t1", "Notruf 112 absetzen"), text("t2", "Erste Hilfe leisten"), rect("r1")],
      appState: {},
      files: {},
    };
    await call(owner, "PATCH", `/v1/whiteboards/${board.id}`, { scene });
    const { course, module } = await draftCourse(ctx.app, owner.token, "Erste Hilfe");

    const add = (content: object) =>
      call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "whiteboard",
        title: "Ablauf",
        content,
      });
    expect((await add({ whiteboardId: crypto.randomUUID() })).statusCode).toBe(400);
    expect((await add({})).statusCode).toBe(400);
    const other = await signup(ctx.app);
    const foreign = (await call(other, "POST", "/v1/whiteboards", { title: "Fremd" })).json().whiteboard;
    expect((await add({ whiteboardId: foreign.id })).statusCode).toBe(400);
    const created = await add({ whiteboardId: board.id });
    expect(created.statusCode).toBe(201);
    const lo = created.json().learningObject;
    expect(lo).toMatchObject({ type: "whiteboard", content: { whiteboardId: board.id } });

    // Not yet published: learners can't open it. Published: they see the board, but may not change it.
    expect((await call(learner, "GET", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const seen = await call(learner, "GET", `/v1/whiteboards/${board.id}`);
    expect(seen.statusCode).toBe(200);
    expect(seen.json().whiteboard).toMatchObject({ id: board.id, title: "Rettungskette", elementCount: 3, usedIn: [] });
    expect(seen.json().whiteboard.scene.elements).toHaveLength(3);
    expect((await call(learner, "PATCH", `/v1/whiteboards/${board.id}`, { title: "x" })).statusCode).toBe(403);
    expect((await call(learner, "GET", "/v1/whiteboards")).statusCode).toBe(403);
    // Another organisation's learners don't get it through the course either.
    const stranger = await addUser(ctx.app, other, "student");
    expect((await call(stranger, "GET", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);

    const listed = (await call(owner, "GET", "/v1/whiteboards")).json().whiteboards[0];
    expect(listed.usedIn).toEqual([
      { learningObjectId: lo.id, title: "Ablauf", courseId: course.id, courseTitle: "Erste Hilfe" },
    ]);
    expect((await call(owner, "DELETE", `/v1/whiteboards/${board.id}`)).statusCode).toBe(409);

    await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
    const chunks = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx<{ text: string }[]>`select text from knowledge_chunks where learning_object_id = ${lo.id}`,
    );
    expect(chunks.map((c) => c.text).join(" ")).toContain("Notruf 112 absetzen");
    expect(chunks.map((c) => c.text).join(" ")).toContain("Erste Hilfe leisten");

    expect((await call(owner, "DELETE", `/v1/learning-objects/${lo.id}`)).statusCode).toBe(204);
    // The published course's version holds it: it stays as evidence of what was learned (ADR 0040).
    const kept = await call(owner, "DELETE", `/v1/whiteboards/${board.id}`);
    expect(kept.statusCode).toBe(409);
    expect(kept.json().error).toBe("in_course_version");
  });
});
