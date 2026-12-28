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

const node = (id: string, label: string, x = 0) => ({
  id,
  label,
  x,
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
const RULES = { formulas: true, budget: true, priority: true, done: true };
const BASE = { rules: RULES, columns: [] };
const upload = (u: AuthResponse, id: string, body: string, name: string, type = "text/plain") =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/diagrams/${id}/files`,
    headers: {
      ...bearer(u.token),
      "content-type": "application/octet-stream",
      "x-filename": encodeURIComponent(name),
      "x-file-type": type,
    },
    payload: Buffer.from(body),
  });

describe("diagrams", () => {
  it("creates from a template, lists, saves, renames and deletes a diagram", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");

    const empty = await call(trainer, "POST", "/v1/diagrams", { title: "  Leer ", type: "flow" });
    expect(empty.statusCode).toBe(201);
    expect(empty.json().diagram).toMatchObject({
      title: "Leer",
      type: "flow",
      nodeCount: 0,
      doc: { nodes: [], edges: [] },
    });

    const doc = {
      nodes: [
        node("root", "Datenschutz"),
        { ...node("a", "Lernziele", 240), icon: "target" },
        node("b", "Inhalte", 240),
      ],
      edges: [
        { id: "e1", source: "root", target: "a", kind: "branch", label: "" },
        { id: "e2", source: "a", target: "b", kind: "arrow", label: "bestimmen" },
      ],
    };
    const created = await call(trainer, "POST", "/v1/diagrams", { title: "Kursplanung", type: "mindmap", doc });
    expect(created.statusCode).toBe(201);
    const diagram = created.json().diagram;
    expect(diagram).toMatchObject({ title: "Kursplanung", type: "mindmap", nodeCount: 3, doc });
    expect(diagram.createdBy).toBeTruthy();

    // Saving answers with the summary only: the editor has the document already.
    const next = { nodes: doc.nodes.slice(0, 2), edges: doc.edges.slice(0, 1) };
    const saved = await call(trainer, "PATCH", `/v1/diagrams/${diagram.id}`, { doc: next });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().diagram).toMatchObject({ nodeCount: 2, title: "Kursplanung" });
    expect(saved.json().diagram).not.toHaveProperty("doc");

    const renamed = await call(owner, "PATCH", `/v1/diagrams/${diagram.id}`, { title: "Planung" });
    expect(renamed.json().diagram).toMatchObject({ title: "Planung", nodeCount: 2 });
    expect((await call(trainer, "GET", `/v1/diagrams/${diagram.id}`)).json().diagram.doc).toEqual({ ...next, ...BASE });

    const list = (await call(trainer, "GET", "/v1/diagrams")).json().diagrams;
    expect(list.map((d: { title: string }) => d.title)).toEqual(["Planung", "Leer"]);
    expect(list[0]).not.toHaveProperty("doc");

    expect((await call(trainer, "DELETE", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(204);
    expect((await call(trainer, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
    expect((await call(trainer, "DELETE", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
  });

  it("keeps what the info card says about a node, and dependencies between nodes", async () => {
    const owner = await signup(ctx.app);
    const doc = {
      nodes: [
        {
          ...node("quiz", "Quiz Modul 1"),
          prio: 3,
          status: "doing",
          tags: ["Prüfung", "Modul 1"],
          note: "Fragen bis Freitag prüfen",
        },
        { ...node("video", "Video", 240), status: "done" },
      ],
      edges: [{ id: "d1", source: "quiz", target: "video", kind: "dependency", label: "" }],
    };
    const { id } = (await call(owner, "POST", "/v1/diagrams", { title: "Plan", type: "mindmap", doc })).json().diagram;
    expect((await call(owner, "GET", `/v1/diagrams/${id}`)).json().diagram.doc).toEqual({ ...doc, ...BASE });

    // A node from before these fields existed gets their defaults when saved again.
    const { prio, status, tags, note, ...bare } = node("old", "Alt");
    expect([prio, status, tags, note]).toEqual([0, "open", [], ""]);
    expect((await call(owner, "PATCH", `/v1/diagrams/${id}`, { doc: { nodes: [bare], edges: [] } })).statusCode).toBe(
      200,
    );
    expect((await call(owner, "GET", `/v1/diagrams/${id}`)).json().diagram.doc.nodes).toEqual([node("old", "Alt")]);

    for (const bad of [
      { prio: 4 },
      { prio: 1.5 },
      { status: "late" },
      { tags: [" "] },
      { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) },
    ]) {
      const res = await call(owner, "PATCH", `/v1/diagrams/${id}`, {
        doc: { nodes: [{ ...node("a", "A"), ...bad }], edges: [] },
      });
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
    }
  });

  it("adds up costs through formulas and shows the totals in the list", async () => {
    const owner = await signup(ctx.app);
    const branch = (source: string, target: string) => ({
      id: `${source}-${target}`,
      source,
      target,
      kind: "branch",
      label: "",
    });
    const doc = {
      nodes: [
        { ...node("root", "Kursreihe"), formula: "=SUMME(Kinder.Kosten)", budget: 20000 },
        { ...node("prod", "Produktion"), formula: "=SUM(children.cost) * 1,1" },
        { ...node("shoot", "Videodreh"), cost: 12500 },
        { ...node("voice", "Sprache"), cost: 2400 },
        { ...node("lic", "Lizenzen"), cost: 3600 },
        node("loose", "Ohne Kosten"),
      ],
      edges: [branch("root", "prod"), branch("prod", "shoot"), branch("prod", "voice"), branch("root", "lic")],
    };
    const created = (await call(owner, "POST", "/v1/diagrams", { title: "Kosten", type: "org", doc })).json().diagram;
    expect(created.cost).toBeCloseTo(19990);
    expect(created.budget).toBe(20000);

    // Over budget after a change; renaming alone keeps the totals.
    const dearer = { ...doc, nodes: doc.nodes.map((n) => (n.id === "voice" ? { ...n, cost: 4400 } : n)) };
    expect((await call(owner, "PATCH", `/v1/diagrams/${created.id}`, { doc: dearer })).json().diagram.cost).toBeCloseTo(
      22190,
    );
    expect(
      (await call(owner, "PATCH", `/v1/diagrams/${created.id}`, { title: "Kosten 2027" })).json().diagram.cost,
    ).toBeCloseTo(22190);
    const [listed] = (await call(owner, "GET", "/v1/diagrams")).json().diagrams;
    expect(listed).toMatchObject({ title: "Kosten 2027", budget: 20000 });
    expect(listed.cost).toBeCloseTo(22190);

    // With formulas switched off only own costs count; a broken formula gives no value.
    const off = (
      await call(owner, "PATCH", `/v1/diagrams/${created.id}`, { doc: { ...doc, rules: { formulas: false } } })
    ).json().diagram;
    expect(off).toMatchObject({ cost: null, budget: 20000 });
    const broken = { ...doc, nodes: doc.nodes.map((n) => (n.id === "root" ? { ...n, formula: "=SUMME(Kinder" } : n)) };
    expect((await call(owner, "PATCH", `/v1/diagrams/${created.id}`, { doc: broken })).json().diagram.cost).toBeNull();

    const empty = (await call(owner, "POST", "/v1/diagrams", { title: "Leer", type: "flow" })).json().diagram;
    expect(empty).toMatchObject({ cost: null, budget: null });
    for (const bad of [{ cost: "12" }, { budget: -1 }, { formula: "x".repeat(201) }]) {
      const res = await call(owner, "PATCH", `/v1/diagrams/${empty.id}`, {
        doc: { nodes: [{ ...node("a", "A"), ...bad }], edges: [] },
      });
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
    }
  });

  it("keeps a Kanban board's columns and cards, and the other kinds' shapes", async () => {
    const owner = await signup(ctx.app);
    const columns = [
      { id: "todo", title: "Ideen", limit: null },
      { id: "doing", title: "In Arbeit", limit: 3 },
    ];
    const doc = {
      nodes: [
        { ...node("a", "Drehbuch"), column: "doing", prio: 3 },
        { ...node("b", "Sprache"), column: "doing" },
        { ...node("c", "Glossar"), column: "todo" },
      ],
      edges: [{ id: "w", source: "b", target: "a", kind: "dependency", label: "" }],
      columns,
    };
    const board = (await call(owner, "POST", "/v1/diagrams", { title: "Produktion", type: "kanban", doc })).json()
      .diagram;
    expect(board).toMatchObject({ type: "kanban", nodeCount: 3 });
    expect((await call(owner, "GET", `/v1/diagrams/${board.id}`)).json().diagram.doc).toEqual({ ...doc, rules: RULES });

    for (const bad of [
      { ...doc, nodes: [{ ...node("a", "A"), column: "gone" }], edges: [] },
      { ...doc, columns: [...columns, { id: "todo", title: "Doppelt" }] },
      { nodes: [], edges: [], columns: [{ id: "x", title: "  " }] },
      { nodes: [], edges: [], columns: [{ id: "x", title: "X", limit: 0 }] },
    ]) {
      expect(
        (await call(owner, "PATCH", `/v1/diagrams/${board.id}`, { doc: bad })).statusCode,
        JSON.stringify(bad.columns),
      ).toBe(400);
    }

    const shapes = ["milestone", "zone", "ring", "band", "line"].map((shape, i) => ({
      ...node(`s${i}`, shape),
      shape,
    }));
    for (const type of ["fishbone", "timeline", "funnel", "matrix", "venn", "onion", "tags"]) {
      const res = await call(owner, "POST", "/v1/diagrams", { title: type, type, doc: { nodes: shapes, edges: [] } });
      expect(res.statusCode, type).toBe(201);
    }
  });

  it("rejects documents that don't hold together", async () => {
    const owner = await signup(ctx.app);
    const { id } = (await call(owner, "POST", "/v1/diagrams", { title: "Ablauf", type: "flow" })).json().diagram;
    const bad = [
      { title: "  " },
      { doc: { nodes: [node("a", "A"), node("a", "B")], edges: [] } },
      { doc: { nodes: [node("a", "A")], edges: [{ id: "e", source: "a", target: "missing", kind: "arrow" }] } },
      { doc: { nodes: [{ ...node("a", "A"), shape: "star" }], edges: [] } },
      { doc: { nodes: "nope", edges: [] } },
    ];
    for (const body of bad) expect((await call(owner, "PATCH", `/v1/diagrams/${id}`, body)).statusCode).toBe(400);
    expect((await call(owner, "POST", "/v1/diagrams", { title: "x", type: "gantt" })).statusCode).toBe(400);
  });

  it("keeps diagrams from learners and from other organisations", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const diagram = (await call(owner, "POST", "/v1/diagrams", { title: "Intern", type: "org" })).json().diagram;

    expect((await call(learner, "GET", "/v1/diagrams")).statusCode).toBe(403);
    // Not shown in any course: learners can't open it.
    expect((await call(learner, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
    expect((await call(learner, "POST", "/v1/diagrams", { title: "x", type: "org" })).statusCode).toBe(403);
    expect((await call(learner, "PATCH", `/v1/diagrams/${diagram.id}`, { title: "x" })).statusCode).toBe(403);
    expect((await call(learner, "DELETE", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(403);

    const other = await signup(ctx.app);
    expect((await call(other, "GET", "/v1/diagrams")).json().diagrams).toEqual([]);
    expect((await call(other, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
    expect((await call(other, "PATCH", `/v1/diagrams/${diagram.id}`, { title: "Gekapert" })).statusCode).toBe(404);
    expect((await call(other, "DELETE", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
    expect((await call(owner, "GET", `/v1/diagrams/${diagram.id}`)).json().diagram.title).toBe("Intern");
  });

  it("links Academy content of the organisation and shows its titles", async () => {
    const owner = await signup(ctx.app);
    const board = (await call(owner, "POST", "/v1/whiteboards", { title: "Datenflüsse" })).json().whiteboard;
    const { course } = await draftCourse(ctx.app, owner.token, "Datenschutz kompakt");
    const offered = (await call(owner, "GET", "/v1/diagrams/content")).json().content;
    expect(offered).toEqual(
      expect.arrayContaining([
        { kind: "whiteboard", id: board.id, title: "Datenflüsse" },
        { kind: "course", id: course.id, title: "Datenschutz kompakt" },
      ]),
    );

    // Another organisation's board can be named in a document, but never shows.
    const other = await signup(ctx.app);
    const foreign = (await call(other, "POST", "/v1/whiteboards", { title: "Fremd" })).json().whiteboard;
    expect(
      (await call(other, "GET", "/v1/diagrams/content")).json().content.map((c: { id: string }) => c.id),
    ).not.toContain(board.id);
    const links = [
      { kind: "whiteboard", id: board.id },
      { kind: "course", id: course.id },
      { kind: "whiteboard", id: foreign.id },
    ];
    const doc = { nodes: [{ ...node("a", "Plan"), links }], edges: [] };
    const created = (await call(owner, "POST", "/v1/diagrams", { title: "Plan", type: "mindmap", doc })).json().diagram;
    expect(created.doc.nodes[0].links).toEqual(links);
    expect(created.linked).toHaveLength(2);
    expect(created.linked).toEqual(
      expect.arrayContaining([
        { kind: "whiteboard", id: board.id, title: "Datenflüsse" },
        { kind: "course", id: course.id, title: "Datenschutz kompakt" },
      ]),
    );

    const tooMany = { nodes: [{ ...node("a", "A"), links: Array.from({ length: 11 }, () => links[0]) }], edges: [] };
    expect((await call(owner, "PATCH", `/v1/diagrams/${created.id}`, { doc: tooMany })).statusCode).toBe(400);
    expect(
      (
        await call(owner, "PATCH", `/v1/diagrams/${created.id}`, {
          doc: { nodes: [{ ...node("a", "A"), links: [{ kind: "quiz", id: course.id }] }], edges: [] },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("keeps files with a diagram, hands them out as downloads only, and deletes them", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { id } = (await call(owner, "POST", "/v1/diagrams", { title: "Mit Dateien", type: "mindmap" })).json()
      .diagram;

    const sent = await upload(owner, id, "<script>alert(1)</script>", "Plan für März.html", "text/html");
    expect(sent.statusCode).toBe(201);
    const file = sent.json().file;
    expect(file).toMatchObject({ filename: "Plan für März.html", contentType: "text/html", sizeBytes: 25 });
    expect((await call(owner, "GET", `/v1/diagrams/${id}`)).json().diagram.files).toEqual([file]);

    const got = await call(owner, "GET", `/v1/diagrams/${id}/files/${file.id}`);
    expect(got.statusCode).toBe(200);
    expect(got.body).toBe("<script>alert(1)</script>");
    expect(got.headers["content-type"]).toBe("application/octet-stream");
    expect(got.headers["content-disposition"]).toContain("attachment;");
    expect(got.headers["content-disposition"]).toContain("filename*=UTF-8''Plan%20f%C3%BCr%20M%C3%A4rz.html");
    expect(got.headers["x-content-type-options"]).toBe("nosniff");

    // Folders in the name are dropped; a PDF keeps its type.
    const pdf = (await upload(owner, id, "%PDF-1.4", "../../etc/Angebot.pdf", "application/pdf")).json().file;
    expect(pdf.filename).toBe("Angebot.pdf");
    expect((await call(owner, "GET", `/v1/diagrams/${id}/files/${pdf.id}`)).headers["content-type"]).toBe(
      "application/pdf",
    );

    expect((await upload(learner, id, "x", "a.txt")).statusCode).toBe(403);
    expect((await call(learner, "GET", `/v1/diagrams/${id}/files/${file.id}`)).statusCode).toBe(404);
    const other = await signup(ctx.app);
    expect((await upload(other, id, "x", "a.txt")).statusCode).toBe(404);
    expect((await call(other, "GET", `/v1/diagrams/${id}/files/${file.id}`)).statusCode).toBe(404);
    expect((await call(other, "DELETE", `/v1/diagrams/${id}/files/${file.id}`)).statusCode).toBe(404);

    expect((await call(owner, "DELETE", `/v1/diagrams/${id}/files/${file.id}`)).statusCode).toBe(204);
    expect((await call(owner, "GET", `/v1/diagrams/${id}/files/${file.id}`)).statusCode).toBe(404);
    expect((await call(owner, "DELETE", `/v1/diagrams/${id}`)).statusCode).toBe(204);
    expect((await call(owner, "GET", `/v1/diagrams/${id}/files/${pdf.id}`)).statusCode).toBe(404);
  });

  it("shows a diagram to learners through a published course item, indexes its text, and protects it from deletion", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const doc = {
      nodes: [
        { ...node("a", "Notruf 112 absetzen"), note: "Ruhig bleiben", tags: ["Erste Hilfe"] },
        node("b", "Atmung prüfen"),
      ],
      edges: [{ id: "e", source: "a", target: "b", kind: "arrow", label: "danach" }],
    };
    const diagram = (await call(owner, "POST", "/v1/diagrams", { title: "Rettungskette", type: "flow", doc })).json()
      .diagram;
    const file = (await upload(owner, diagram.id, "Merkblatt", "Merkblatt.pdf", "application/pdf")).json().file;
    const { course, module } = await draftCourse(ctx.app, owner.token, "Erste Hilfe");

    const add = (content: object) =>
      call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, { type: "diagram", title: "Ablauf", content });
    expect((await add({ diagramId: crypto.randomUUID() })).statusCode).toBe(400);
    expect((await add({})).statusCode).toBe(400);
    const other = await signup(ctx.app);
    const foreign = (await call(other, "POST", "/v1/diagrams", { title: "Fremd", type: "flow" })).json().diagram;
    expect((await add({ diagramId: foreign.id })).statusCode).toBe(400);
    const created = await add({ diagramId: diagram.id });
    expect(created.statusCode).toBe(201);
    const lo = created.json().learningObject;
    expect(lo).toMatchObject({ type: "diagram", content: { diagramId: diagram.id } });

    // Not yet published: learners can't open it. Published: they see it and its files, but may not change it.
    expect((await call(learner, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const seen = await call(learner, "GET", `/v1/diagrams/${diagram.id}`);
    expect(seen.statusCode).toBe(200);
    expect(seen.json().diagram).toMatchObject({
      id: diagram.id,
      title: "Rettungskette",
      nodeCount: 2,
      usedIn: [],
      files: [file],
    });
    expect((await call(learner, "GET", `/v1/diagrams/${diagram.id}/files/${file.id}`)).body).toBe("Merkblatt");
    expect((await call(learner, "PATCH", `/v1/diagrams/${diagram.id}`, { title: "x" })).statusCode).toBe(403);
    expect((await upload(learner, diagram.id, "x", "a.txt")).statusCode).toBe(403);
    expect((await call(learner, "GET", "/v1/diagrams")).statusCode).toBe(403);
    const stranger = await addUser(ctx.app, other, "student");
    expect((await call(stranger, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);

    const listed = (await call(owner, "GET", "/v1/diagrams"))
      .json()
      .diagrams.find((d: { id: string }) => d.id === diagram.id);
    expect(listed.usedIn).toEqual([
      { learningObjectId: lo.id, title: "Ablauf", courseId: course.id, courseTitle: "Erste Hilfe" },
    ]);
    expect((await call(owner, "DELETE", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(409);

    await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
    const chunks = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx<{ text: string }[]>`select text from knowledge_chunks where learning_object_id = ${lo.id}`,
    );
    const words = chunks.map((c) => c.text).join(" ");
    for (const w of ["Notruf 112 absetzen", "Atmung prüfen", "Ruhig bleiben", "danach"]) expect(words).toContain(w);

    expect((await call(owner, "DELETE", `/v1/learning-objects/${lo.id}`)).statusCode).toBe(204);
    // The published course's version holds it: it stays as evidence of what was learned (ADR 0040).
    const kept = await call(owner, "DELETE", `/v1/diagrams/${diagram.id}`);
    expect(kept.statusCode).toBe(409);
    expect(kept.json().error).toBe("in_course_version");
  });

  it("shows a diagram a quiz question shows to the course's learners, and only the organisation's (ADR 0594)", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const diagram = (await call(owner, "POST", "/v1/diagrams", { title: "Netz", type: "flow" })).json().diagram;
    const { course, module } = await draftCourse(ctx.app, owner.token, "Netze");
    const question = (diagramId: string) => ({
      id: "q1",
      prompt: "Which node is the **router**?",
      media: { kind: "diagram", diagramId },
      options: [
        { id: "a", text: "A" },
        { id: "b", text: "B" },
      ],
      correctOptionIds: ["a"],
    });
    const add = (diagramId: string) =>
      call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "quiz",
        title: "Quiz",
        content: { questions: [question(diagramId)], passThreshold: 0.5 },
      });
    const other = await signup(ctx.app);
    const foreign = (await call(other, "POST", "/v1/diagrams", { title: "Fremd", type: "flow" })).json().diagram;
    expect((await add(foreign.id)).statusCode).toBe(400);
    expect((await add(crypto.randomUUID())).statusCode).toBe(400);
    expect((await add(diagram.id)).statusCode).toBe(201);
    expect((await call(learner, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    expect((await call(learner, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(200);
  });
});
