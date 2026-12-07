// Presenting in a live session: the screen, a presentation, prepared content, a whiteboard and a diagram. Its
// own file to keep live.test.ts small; each test starts its own session (live-fixtures.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { inHour, liveFixtures } from "./live-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ liveMaxPublishers: 3 });
});
afterAll(() => ctx.close());

const { call, liveSession, draftModule, join, listen } = liveFixtures(() => ctx);

describe("presenting", () => {
  it("lets presenters put their screen on the stage, and clears it when they stop or lose the role", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    const presenter = await addUser(ctx.app, owner, "student");
    for (const u of [learner, presenter]) await join(u, session.id);
    const { events, stop } = await listen(owner.user.tenantId, session.id);
    const url = `/v1/live-sessions/${session.id}/presenting`;

    // Attendees can't present.
    expect((await call(learner, "PUT", url, { kind: "screen" })).statusCode).toBe(403);

    const res = await call(instructor, "PUT", url, { kind: "screen" });
    expect(res.statusCode).toBe(200);
    expect(res.json().presenting).toMatchObject({ userId: instructor.user.id, name: "A trainer", kind: "screen" });
    expect((await join(learner, session.id)).session.presenting).toMatchObject({
      userId: instructor.user.id,
      kind: "screen",
    });

    // Another presenter takes over the stage.
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: presenter.user.id,
      onStage: true,
    });
    await call(presenter, "PUT", url, { kind: "screen" });
    expect((await join(learner, session.id)).session.presenting?.userId).toBe(presenter.user.id);

    // Losing the presenter role ends their presentation.
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: presenter.user.id,
      onStage: false,
    });
    expect((await join(learner, session.id)).session.presenting).toBeNull();

    await call(instructor, "PUT", url, { kind: "screen" });
    // Attendees can't take the stage away; the presenter can stop.
    expect((await call(learner, "DELETE", url)).statusCode).toBe(403);
    expect((await call(instructor, "DELETE", url)).statusCode).toBe(200);
    expect((await join(learner, session.id)).session.presenting).toBeNull();

    const stages = () =>
      events
        .filter((e) => e.kind === "stage")
        .map((e) => (e.kind === "stage" ? (e.presenting?.userId ?? null) : undefined));
    await expect.poll(stages).toEqual([instructor.user.id, presenter.user.id, null, instructor.user.id, null]);
    await stop();
  });

  it("names the course, and empties the stage when the session ends", async () => {
    const owner = await signup(ctx.app);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const { course } = await draftCourse(ctx.app, instructor.token, "Erste Hilfe");
    const { session } = (
      await call(instructor, "POST", "/v1/live-sessions", {
        title: "Fragestunde",
        scheduledStart: inHour(),
        courseId: course.id,
      })
    ).json();
    expect(session).toMatchObject({ courseId: course.id, courseTitle: "Erste Hilfe", presenting: null });
    await join(instructor, session.id);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(instructor, "PUT", `/v1/live-sessions/${session.id}/presenting`, { kind: "screen" });
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/end`);
    expect((await call(instructor, "GET", `/v1/live-sessions/${session.id}`)).json().session.presenting).toBeNull();
  });
});

describe("presenting content", () => {
  it("shows a presentation slide by slide, with files only for what is on the stage", async () => {
    const { owner, instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const url = `/v1/live-sessions/${session.id}/presenting`;
    const deck = (await call(instructor, "POST", "/v1/presentations", { kind: "pdf", title: "Wiederbelebung" })).json()
      .presentation;
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/materials`, { kind: "presentation", id: deck.id });

    // Nothing presented: no content to fetch.
    expect((await call(learner, "GET", `${url}/content`)).statusCode).toBe(404);

    const res = await call(instructor, "PUT", url, { kind: "presentation", presentationId: deck.id });
    expect(res.json().presenting).toMatchObject({
      kind: "presentation",
      presentationId: deck.id,
      title: "Wiederbelebung",
      slide: 0,
    });
    const material = (await call(learner, "GET", `${url}/content`)).json().material;
    expect(material).toMatchObject({ kind: "presentation", presentation: { id: deck.id, title: "Wiederbelebung" } });

    expect((await call(instructor, "PATCH", url, { slide: 3 })).json().presenting.slide).toBe(3);
    expect((await join(learner, session.id)).session.presenting).toMatchObject({ kind: "presentation", slide: 3 });
    // Only the one presenting moves on, and only what fits.
    expect((await call(learner, "PATCH", url, { slide: 1 })).statusCode).toBe(409);
    expect((await call(instructor, "PATCH", url, { playing: true, positionMs: 0 })).statusCode).toBe(400);

    // A learner made presenter may share a screen, but not the organisation's library.
    const presenter = await addUser(ctx.app, owner, "student");
    await join(presenter, session.id);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/stage`, {
      userId: presenter.user.id,
      onStage: true,
    });
    expect((await call(presenter, "PUT", url, { kind: "presentation", presentationId: deck.id })).statusCode).toBe(403);
    expect((await call(presenter, "PUT", url, { kind: "screen" })).statusCode).toBe(200);
    expect((await call(learner, "GET", `${url}/content`)).statusCode).toBe(404);
  });

  it("shows course items: texts, and videos once they are ready", async () => {
    const { instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const url = `/v1/live-sessions/${session.id}/presenting`;
    const { module, lo: video } = await draftCourse(ctx.app, instructor.token);
    const reading = (
      await call(instructor, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "reading",
        title: "Ablauf",
        content: { body: "# Prüfen, rufen, drücken" },
      })
    ).json().learningObject;
    const quiz = (
      await call(instructor, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "quiz",
        title: "Test",
        content: {
          questions: [
            {
              id: "q1",
              prompt: "Wie oft drücken?",
              options: [
                { id: "a", text: "30" },
                { id: "b", text: "15" },
              ],
              correctOptionIds: ["a"],
            },
          ],
        },
      })
    ).json().learningObject;

    expect((await call(instructor, "PUT", url, { kind: "item", learningObjectId: video.id })).json().error).toBe(
      "not_ready",
    );
    expect((await call(instructor, "PUT", url, { kind: "item", learningObjectId: quiz.id })).json().error).toBe(
      "not_presentable",
    );

    await call(instructor, "POST", `/v1/live-sessions/${session.id}/materials`, { kind: "item", id: reading.id });
    expect(
      (await call(instructor, "PUT", url, { kind: "item", learningObjectId: reading.id })).json().presenting,
    ).toMatchObject({ kind: "reading", title: "Ablauf" });
    expect((await call(learner, "GET", `${url}/content`)).json().material).toEqual({
      kind: "reading",
      title: "Ablauf",
      body: "# Prüfen, rufen, drücken",
    });
  });
});

describe("prepared content", () => {
  it("shows only what was prepared for the session, and items of its own course", async () => {
    const owner = await signup(ctx.app);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, instructor.token, "Erste Hilfe");
    const other = await draftCourse(ctx.app, instructor.token, "Brandschutz");
    const { session } = (
      await call(instructor, "POST", "/v1/live-sessions", {
        title: "Erste Hilfe am Kind",
        scheduledStart: inHour(),
        courseId: course.id,
      })
    ).json();
    const materials = `/v1/live-sessions/${session.id}/materials`;
    const deck = (await call(instructor, "POST", "/v1/presentations", { kind: "pdf", title: "Wiederbelebung" })).json()
      .presentation;
    const spare = (
      await call(instructor, "POST", "/v1/presentations", { kind: "pdf", title: "Nicht vorbereitet" })
    ).json().presentation;
    const board = (await call(instructor, "POST", "/v1/whiteboards", { title: "Ablaufskizze" })).json().whiteboard;
    const reading = (
      await call(instructor, "POST", `/v1/modules/${other.module.id}/learning-objects`, {
        type: "reading",
        title: "Fluchtwege",
        content: { body: "Grün" },
      })
    ).json().learningObject;

    // Planning: the host sets the list, in order; doubles count once, unknown things are refused.
    expect((await call(instructor, "GET", materials)).json()).toEqual({ materials: [] });
    expect(
      (await call(instructor, "PUT", materials, { items: [{ kind: "whiteboard", id: crypto.randomUUID() }] }))
        .statusCode,
    ).toBe(404);
    const set = await call(instructor, "PUT", materials, {
      items: [
        { kind: "whiteboard", id: board.id },
        { kind: "presentation", id: deck.id },
        { kind: "item", id: reading.id },
        { kind: "presentation", id: deck.id },
      ],
    });
    expect(set.statusCode).toBe(200);
    expect(set.json().materials).toEqual([
      { kind: "whiteboard", id: board.id, title: "Ablaufskizze", elements: 0 },
      { kind: "presentation", id: deck.id, title: "Wiederbelebung", slides: 0 },
      { kind: "item", id: reading.id, title: "Fluchtwege", itemType: "reading", module: other.module.title },
    ]);
    // Learners neither see nor change it.
    expect((await call(learner, "GET", materials)).statusCode).toBe(403);
    expect((await call(learner, "PUT", materials, { items: [] })).statusCode).toBe(403);

    await join(instructor, session.id);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    const url = `/v1/live-sessions/${session.id}/presenting`;
    expect((await call(instructor, "PUT", url, { kind: "presentation", presentationId: deck.id })).statusCode).toBe(
      200,
    );
    expect((await call(instructor, "PUT", url, { kind: "item", learningObjectId: reading.id })).statusCode).toBe(200);
    // Not prepared: refused, also an item of another course.
    const refused = await call(instructor, "PUT", url, { kind: "presentation", presentationId: spare.id });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("not_prepared");
    const otherItem = (
      await call(instructor, "POST", `/v1/modules/${other.module.id}/learning-objects`, {
        type: "reading",
        title: "Löscher",
        content: { body: "Rot" },
      })
    ).json().learningObject;
    expect((await call(instructor, "PUT", url, { kind: "item", learningObjectId: otherItem.id })).json().error).toBe(
      "not_prepared",
    );
    // Items of the session's own course need no preparing.
    const own = (
      await call(instructor, "POST", `/v1/modules/${(await draftModule(instructor, course.id)).id}/learning-objects`, {
        type: "reading",
        title: "Stabile Seitenlage",
        content: { body: "Seite" },
      })
    ).json().learningObject;
    expect((await call(instructor, "PUT", url, { kind: "item", learningObjectId: own.id })).statusCode).toBe(200);

    // In the room, something new (a PDF just uploaded) is added to the end and can be shown.
    const added = await call(instructor, "POST", materials, { kind: "presentation", id: spare.id });
    expect(added.json().materials.map((m: { id: string }) => m.id)).toEqual([board.id, deck.id, reading.id, spare.id]);
    expect((await call(instructor, "PUT", url, { kind: "presentation", presentationId: spare.id })).statusCode).toBe(
      200,
    );
    // Only people presenting add; deleted things drop out of the list.
    const colleague = await addUser(ctx.app, owner, "trainer");
    expect((await call(colleague, "POST", materials, { kind: "presentation", id: deck.id })).statusCode).toBe(403);
    await call(instructor, "DELETE", `/v1/whiteboards/${board.id}`);
    expect((await call(instructor, "GET", materials)).json().materials.map((m: { id: string }) => m.id)).toEqual([
      deck.id,
      reading.id,
      spare.id,
    ]);
  });
});

describe("presenting a whiteboard", () => {
  it("shows the board as saved to everyone in the session, without opening the board list to them", async () => {
    const { instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const url = `/v1/live-sessions/${session.id}/presenting`;
    const board = (await call(instructor, "POST", "/v1/whiteboards", { title: "Ablaufskizze" })).json().whiteboard;
    const scene = {
      elements: [{ id: "r1", type: "rectangle", version: 3, x: 10, y: 20, width: 100, height: 50 }],
      appState: { viewBackgroundColor: "#ffffff" },
      files: {},
    };
    await call(instructor, "PATCH", `/v1/whiteboards/${board.id}`, { scene });
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/materials`, { kind: "whiteboard", id: board.id });

    const res = await call(instructor, "PUT", url, { kind: "whiteboard", whiteboardId: board.id });
    expect(res.json().presenting).toMatchObject({ kind: "whiteboard", whiteboardId: board.id, title: "Ablaufskizze" });
    const material = (await call(learner, "GET", `${url}/content`)).json().material;
    expect(material).toMatchObject({
      kind: "whiteboard",
      whiteboardId: board.id,
      scene: { elements: [{ id: "r1", type: "rectangle" }] },
    });

    // Learners still can't open boards themselves.
    expect((await call(learner, "GET", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
    // Unknown boards can't be shown.
    expect(
      (await call(instructor, "PUT", url, { kind: "whiteboard", whiteboardId: crypto.randomUUID() })).statusCode,
    ).toBe(404);
  });
});

describe("presenting a diagram", () => {
  const node = (id: string, label: string) => ({
    id,
    label,
    x: 0,
    y: 40,
    w: 160,
    h: 48,
    shape: "round",
    color: "white",
    icon: null,
    prio: 0,
    status: "open",
    tags: [],
    note: "",
    cost: null,
    formula: null,
    budget: null,
    column: null,
    links: [],
    files: [],
  });

  it("shows the diagram read-only to everyone in the session, step by step, with its files through the session", async () => {
    const { instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const url = `/v1/live-sessions/${session.id}/presenting`;
    const materials = `/v1/live-sessions/${session.id}/materials`;
    const board = (await call(instructor, "POST", "/v1/whiteboards", { title: "Skizze" })).json().whiteboard;
    const doc = {
      nodes: [
        node("root", "Erste Hilfe"),
        { ...node("a", "Prüfen"), links: [{ kind: "whiteboard", id: board.id }] },
        node("b", "Rufen"),
      ],
      edges: [
        { id: "e1", source: "root", target: "a", kind: "branch", label: "" },
        { id: "e2", source: "root", target: "b", kind: "branch", label: "" },
      ],
    };
    const diagram = (await call(instructor, "POST", "/v1/diagrams", { title: "Ablauf", type: "mindmap", doc })).json()
      .diagram;
    const file = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/diagrams/${diagram.id}/files`,
        headers: {
          ...bearer(instructor.token),
          "content-type": "application/octet-stream",
          "x-filename": encodeURIComponent("Merkblatt.txt"),
          "x-file-type": "text/plain",
        },
        payload: Buffer.from("30 : 2"),
      })
    ).json().file;

    // Prepared like the rest, listed with its nodes.
    expect((await call(instructor, "PUT", url, { kind: "diagram", diagramId: diagram.id })).json().error).toBe(
      "not_prepared",
    );
    expect((await call(instructor, "POST", materials, { kind: "diagram", id: crypto.randomUUID() })).statusCode).toBe(
      404,
    );
    const added = await call(instructor, "POST", materials, { kind: "diagram", id: diagram.id });
    expect(added.json().materials).toEqual([{ kind: "diagram", id: diagram.id, title: "Ablauf", nodes: 3 }]);

    // Nothing on the stage: no diagram files.
    expect((await call(learner, "GET", `${url}/files/${file.id}`)).statusCode).toBe(404);

    const res = await call(instructor, "PUT", url, { kind: "diagram", diagramId: diagram.id });
    expect(res.statusCode).toBe(200);
    expect(res.json().presenting).toMatchObject({ kind: "diagram", diagramId: diagram.id, title: "Ablauf", step: 0 });
    const material = (await call(learner, "GET", `${url}/content`)).json().material;
    expect(material.kind).toBe("diagram");
    expect(material.diagram).toMatchObject({
      id: diagram.id,
      title: "Ablauf",
      type: "mindmap",
      nodeCount: 3,
      usedIn: [],
    });
    expect(material.diagram.doc.nodes.map((n: { label: string }) => n.label)).toEqual([
      "Erste Hilfe",
      "Prüfen",
      "Rufen",
    ]);
    expect(material.diagram.linked).toEqual([{ kind: "whiteboard", id: board.id, title: "Skizze" }]);
    expect(material.diagram.files).toEqual([file]);

    // Files come through the session; the diagram itself stays closed to learners.
    const got = await call(learner, "GET", `${url}/files/${file.id}`);
    expect(got.statusCode).toBe(200);
    expect(got.body).toBe("30 : 2");
    expect(got.headers["content-disposition"]).toContain("attachment");
    expect((await call(learner, "GET", `${url}/files/${crypto.randomUUID()}`)).statusCode).toBe(404);
    expect((await call(learner, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
    expect((await call(learner, "GET", `/v1/diagrams/${diagram.id}/files/${file.id}`)).statusCode).toBe(404);

    // The one presenting moves through the steps; everyone follows.
    expect((await call(instructor, "PATCH", url, { step: 2 })).json().presenting).toMatchObject({
      kind: "diagram",
      step: 2,
    });
    expect((await join(learner, session.id)).session.presenting).toMatchObject({ kind: "diagram", step: 2 });
    expect((await call(learner, "PATCH", url, { step: 1 })).statusCode).toBe(409);
    expect((await call(instructor, "PATCH", url, { slide: 1 })).statusCode).toBe(400);

    // Unknown diagrams can't be shown; another organisation's neither.
    expect((await call(instructor, "PUT", url, { kind: "diagram", diagramId: crypto.randomUUID() })).statusCode).toBe(
      404,
    );
    const elsewhere = await signup(ctx.app);
    const theirs = (await call(elsewhere, "POST", "/v1/diagrams", { title: "Fremd", type: "flow" })).json().diagram;
    expect((await call(instructor, "POST", materials, { kind: "diagram", id: theirs.id })).statusCode).toBe(404);
    // Nor does anyone of another organisation get the files.
    expect((await call(elsewhere, "GET", `${url}/files/${file.id}`)).statusCode).toBe(404);
  });

  it("shows a diagram item of the session's course", async () => {
    const { instructor, learner, session } = await liveSession();
    await join(learner, session.id);
    const url = `/v1/live-sessions/${session.id}/presenting`;
    const { module } = await draftCourse(ctx.app, instructor.token);
    const diagram = (await call(instructor, "POST", "/v1/diagrams", { title: "Ablauf", type: "flow" })).json().diagram;
    const item = (
      await call(instructor, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "diagram",
        title: "Der Ablauf",
        content: { diagramId: diagram.id },
      })
    ).json().learningObject;

    await call(instructor, "POST", `/v1/live-sessions/${session.id}/materials`, { kind: "item", id: item.id });
    const res = await call(instructor, "PUT", url, { kind: "item", learningObjectId: item.id });
    expect(res.json().presenting).toMatchObject({
      kind: "diagram",
      diagramId: diagram.id,
      title: "Der Ablauf",
      step: 0,
    });
    expect((await call(learner, "GET", `${url}/content`)).json().material.diagram).toMatchObject({
      id: diagram.id,
      type: "flow",
      doc: { nodes: [] },
    });
  });
});
