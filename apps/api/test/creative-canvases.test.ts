import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeCanvasEntry, CreativeCanvases, CreativeSpace } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Canvases of a class room (ADR 0097): each person's own, the class's, and a canvas per group. */
let ctx: TestContext,
  owner: AuthResponse & { slug: string },
  trainer: AuthResponse,
  a: AuthResponse,
  b: AuthResponse,
  c: AuthResponse,
  space: CreativeSpace;
const IP = "198.51.100.59";
type Method = "GET" | "POST" | "PUT" | "PATCH";
const call = (u: AuthResponse, method: Method, url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const base = () => "/v1/creative/spaces/" + space.id;
const canvases = async (u: AuthResponse) => {
  const r = await call(u, "GET", base() + "/canvases");
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as CreativeCanvases;
};
const stroke = (id: string) => ({
  id,
  type: "rectangle",
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  updated: Date.now(),
});
const draw = (u: AuthResponse, canvasId: string, id: string) =>
  call(u, "POST", base() + "/artifacts/" + canvasId + "/board", { elements: [stroke(id)], files: {} });
const memberOf = async (u: AuthResponse) =>
  ((await call(u, "GET", base())).json().members as { id: string; me: boolean }[]).find((m) => m.me)!.id;

beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  [a, b, c] = [
    await addUser(ctx.app, owner, "student", IP),
    await addUser(ctx.app, owner, "student", IP),
    await addUser(ctx.app, owner, "student", IP),
  ];
  expect((await call(owner, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true })).statusCode).toBe(
    200,
  );
  const klass = await call(trainer, "POST", "/v1/classes", { name: "Canvas class" });
  const classId = klass.json().class.id as string;
  await call(trainer, "POST", `/v1/classes/${classId}/members`, { userIds: [trainer.user.id], role: "teacher" });
  await call(trainer, "POST", `/v1/classes/${classId}/members`, {
    userIds: [a.user.id, b.user.id, c.user.id],
    role: "learner",
  });
  const r = await call(trainer, "POST", `/v1/creative/classes/${classId}/space`, {});
  expect(r.statusCode, r.body).toBe(201);
  space = r.json().space;
}, 120000);
afterAll(async () => {
  await ctx?.close();
});

describe("canvases of a class room", () => {
  it("gives everyone their own canvas, and the class one canvas everyone draws on", async () => {
    const first = await canvases(a);
    expect(first.mine?.canvasRole).toBe("person");
    expect(first.mine?.editable).toBe(true);
    expect(first.classCanvas).toBeNull();
    expect((await canvases(a)).mine?.id).toBe(first.mine!.id);
    const t = await canvases(trainer);
    expect(t.classCanvas?.canvasRole).toBe("class");
    const again = await canvases(a);
    expect(again.classCanvas?.id).toBe(t.classCanvas!.id);
    expect(again.classCanvas?.editable).toBe(true);
    expect((await draw(b, t.classCanvas!.id, "fromB")).statusCode).toBe(200);
    expect((await draw(a, first.mine!.id, "mine")).statusCode).toBe(200);
  });
  it("shows a person's canvas to the trainers, and to the class only in an open room", async () => {
    const mineA = (await canvases(a)).mine!;
    expect((await canvases(b)).people.map((p) => p.canvas.id)).not.toContain(mineA.id);
    expect((await call(b, "GET", base() + "/artifacts/" + mineA.id)).statusCode).toBe(404);
    const t = await canvases(trainer);
    const seen = t.people.find((p) => p.canvas.id === mineA.id);
    expect(seen?.canvas.editable).toBe(false);
    expect((await draw(trainer, mineA.id, "trainer")).statusCode).toBe(403);
    expect((await call(trainer, "PATCH", base(), { defaultWorkMode: "open" })).statusCode).toBe(200);
    const open = (await canvases(b)).people.find((p) => p.canvas.id === mineA.id);
    expect(open?.canvas.editable).toBe(false);
    expect((await draw(b, mineA.id, "fromB")).statusCode).toBe(403);
    await call(trainer, "PATCH", base(), { defaultWorkMode: "closed" });
  });
  it("gives each group of a project a canvas that keeps its identity when groups change", async () => {
    const p = await call(trainer, "POST", base() + "/projects", { title: "Poster", workMode: "groups" });
    const projectId = p.json().project.id as string;
    const [ma, mb, mc] = [await memberOf(a), await memberOf(b), await memberOf(c)];
    const set = (groups: { name: string; memberIds: string[] }[]) =>
      call(trainer, "PUT", base() + "/projects/" + projectId + "/groups", { groups });
    expect(
      (
        await set([
          { name: "Red", memberIds: [ma, mb] },
          { name: "Blue", memberIds: [mc] },
        ])
      ).statusCode,
    ).toBe(200);
    const red = (await canvases(a)).groups.find((g) => g.groupName === "Red")!;
    expect(red.canvas.editable).toBe(true);
    expect((await canvases(c)).groups.map((g) => g.groupName)).toEqual(["Blue"]);
    expect((await draw(b, red.canvas.id, "together")).statusCode).toBe(200);
    expect((await draw(c, red.canvas.id, "outsider")).statusCode).toBe(404);
    expect(
      (
        await set([
          { name: "Red", memberIds: [ma] },
          { name: "Blue", memberIds: [mb, mc] },
        ])
      ).statusCode,
    ).toBe(200);
    expect((await canvases(a)).groups.find((g) => g.groupName === "Red")?.canvas.id).toBe(red.canvas.id);
    expect((await canvases(b)).groups.map((g) => g.groupName)).toEqual(["Blue"]);
    expect((await canvases(trainer)).groups.map((g) => g.groupName).sort()).toEqual(["Blue", "Red"]);
  });
  it("lets a file tile show only a file of the same canvas", async () => {
    const mine = (await canvases(a)).mine!;
    const tile = {
      ...stroke("pin"),
      type: "embeddable",
      link: "https://tool.academy.invalid/file",
      customData: { assetId: "00000000-0000-4000-8000-000000000000", name: "x.pdf" },
    };
    expect(
      (await call(a, "POST", base() + "/artifacts/" + mine.id + "/board", { elements: [tile], files: {} })).statusCode,
    ).toBe(400);
    const empty = { ...stroke("pin2"), type: "embeddable", link: "https://tool.academy.invalid/file", customData: {} };
    expect(
      (await call(a, "POST", base() + "/artifacts/" + mine.id + "/board", { elements: [empty], files: {} })).statusCode,
    ).toBe(200);
  });
  it("lets a picture tile show only a picture of the same canvas", async () => {
    const mine = (await canvases(a)).mine!;
    const tile = {
      ...stroke("pic"),
      type: "embeddable",
      link: "https://tool.academy.invalid/picture",
      customData: { assetId: "00000000-0000-4000-8000-000000000000", name: "x.png" },
    };
    expect(
      (await call(a, "POST", base() + "/artifacts/" + mine.id + "/board", { elements: [tile], files: {} })).statusCode,
    ).toBe(400);
    const note = {
      ...stroke("note"),
      type: "embeddable",
      link: "https://tool.academy.invalid/note",
      customData: { text: "Idee", color: "#ffec99" },
    };
    expect(
      (await call(a, "POST", base() + "/artifacts/" + mine.id + "/board", { elements: [note], files: {} })).statusCode,
    ).toBe(200);
  });
  it("lists one's own, the class's and one's groups' canvases across class rooms", async () => {
    const list = async (u: AuthResponse) => {
      const r = await call(u, "GET", "/v1/creative/canvases?scope=organisation");
      expect(r.statusCode, r.body).toBe(200);
      return r.json().canvases as CreativeCanvasEntry[];
    };
    const forA = await list(a);
    expect(forA.filter((c) => c.role === "person").map((c) => c.id)).toEqual([(await canvases(a)).mine!.id]);
    expect(forA.filter((c) => c.role === "class")).toHaveLength(1);
    expect(forA.filter((c) => c.role === "group").map((c) => c.groupName)).toEqual(["Red"]);
    expect(forA.every((c) => c.spaceId === space.id && c.spaceTitle === space.title)).toBe(true);
    const forTrainer = await list(trainer);
    expect(
      forTrainer
        .filter((c) => c.role === "group")
        .map((c) => c.groupName)
        .sort(),
    ).toEqual(["Blue", "Red"]);
    expect(forTrainer.filter((c) => c.role === "person")).toHaveLength(1);
  });
});

/** Boards a trainer sets up, copying between canvases, and files of up to 50 MB (ADRs 0101, 0103). */
describe("the canvas assistant", () => {
  const ask = (u: AuthResponse, canvasId: string, instruction: string) =>
    call(u, "POST", base() + "/artifacts/" + canvasId + "/assistant", {
      instruction,
      context: "Notiz: Farben",
      catalogue: "ideas: Idea workshop: Question → Ideas",
      language: "de",
    });
  it("turns a request into a plan; learners only where the trainers allow it and their organisation offers AI", async () => {
    const classCanvas = (await canvases(trainer)).classCanvas!;
    expect((await call(trainer, "GET", base() + "/assistant")).json()).toEqual({
      available: true,
      whose: "organisation",
      reason: null,
    });
    const planned = await ask(trainer, classCanvas.id, "Sammle Ideen zu Farben");
    expect(planned.statusCode, planned.body).toBe(200);
    const { plan } = planned.json();
    expect(plan.reply).toContain("Sammle Ideen");
    expect(plan.sheets[0].items.map((i: { kind: string }) => i.kind)).toEqual(["note", "table"]);
    // A correction from the preview goes along with the plan shown.
    const changed = await call(trainer, "POST", base() + "/artifacts/" + classCanvas.id + "/assistant", {
      instruction: "Nur drei Notizen",
      previous: JSON.stringify(plan),
    });
    expect(changed.statusCode, changed.body).toBe(200);
    // Learners: off in the room until a trainer allows it, then their organisation's switch.
    const mine = (await canvases(a)).mine!;
    expect((await call(a, "GET", base() + "/assistant")).json()).toEqual({
      available: false,
      whose: null,
      reason: "room_off",
    });
    expect((await ask(a, mine.id, "Hilf mir")).json().error).toBe("assistant_room_off");
    expect((await call(a, "PATCH", base(), { assistant: true })).statusCode).toBe(403);
    expect((await call(trainer, "PATCH", base(), { assistant: true })).json().space.assistant).toBe(true);
    expect((await call(a, "GET", base() + "/assistant")).json()).toEqual({
      available: false,
      whose: null,
      reason: "org_off",
    });
    expect((await ask(a, mine.id, "Hilf mir")).json().error).toBe("ai_not_enabled");
    expect((await call(owner, "PUT", "/v1/admin/ai-for-learners", { enabled: true })).statusCode).toBe(200);
    expect((await call(a, "GET", base() + "/assistant")).json().available).toBe(true);
    expect((await ask(a, mine.id, "Hilf mir")).statusCode).toBe(200);
    // Only on a canvas one may draw on.
    expect((await ask(b, mine.id, "Hilf mir")).statusCode).not.toBe(200);
    expect(
      (await call(trainer, "POST", base() + "/artifacts/" + classCanvas.id + "/assistant", { instruction: "" }))
        .statusCode,
    ).toBe(400);
  });
  it("keeps the mark of the assistant's work: made, then edited, never taken off", async () => {
    const classCanvas = (await canvases(trainer)).classCanvas!,
      url = base() + "/artifacts/" + classCanvas.id + "/board";
    const note = (version: number, data: Record<string, unknown>) => ({
      ...stroke("ai-note"),
      version,
      versionNonce: version,
      type: "embeddable",
      link: "https://tool.academy.invalid/note",
      customData: { text: "Idee", color: "#fff3bf", ...data },
    });
    expect((await call(trainer, "POST", url, { elements: [note(1, { ai: "made" })], files: {} })).statusCode).toBe(200);
    const stripped = await call(a, "POST", url, { elements: [note(2, { text: "Meine Idee" })], files: {} });
    expect(stripped.statusCode).toBe(400);
    expect(stripped.json().error).toBe("creative_ai_mark");
    expect(
      (await call(a, "POST", url, { elements: [note(3, { text: "Meine Idee", ai: "edited" })], files: {} })).statusCode,
    ).toBe(200);
    expect(
      (await call(a, "POST", url, { elements: [note(4, { text: "Meine Idee", ai: "made" })], files: {} })).statusCode,
    ).toBe(400);
  });
});

describe("boards of a class room", () => {
  const upload = async (u: AuthResponse, artifactId: string, bytes: Buffer, name: string) => {
    const revision = (await call(u, "GET", base() + "/artifacts/" + artifactId)).json().artifact.revision as number;
    return ctx.app.inject({
      method: "POST",
      url: base() + "/artifacts/" + artifactId + "/assets",
      remoteAddress: IP,
      payload: bytes,
      headers: {
        ...bearer(u.token),
        "content-type": "application/octet-stream",
        "x-file-name": name,
        "x-file-size": String(bytes.length),
        "x-creative-revision": String(revision),
      },
    });
  };
  const tile = (id: string, assetId: string) => ({
    ...stroke(id),
    type: "embeddable",
    link: "https://tool.academy.invalid/file",
    customData: { assetId, name: "notes.txt" },
  });
  const board = async (body: Record<string, unknown>) => {
    const r = await call(trainer, "POST", base() + "/boards", body);
    expect(r.statusCode, r.body).toBe(201);
    return r.json().board as { id: string };
  };
  const ofBoard = async (u: AuthResponse, boardId: string) =>
    (await canvases(u)).boards.find((b) => b.board.id === boardId);

  it("gives everyone their own copy of a personal board", async () => {
    const b = await board({ title: "Sketches week 1", kind: "person" });
    const mineA = (await ofBoard(a, b.id))!.mine!;
    expect(mineA.boardId).toBe(b.id);
    expect(mineA.editable).toBe(true);
    expect(mineA.id).not.toBe((await canvases(a)).mine!.id);
    expect((await draw(a, mineA.id, "week1")).statusCode).toBe(200);
    expect((await ofBoard(trainer, b.id))!.people.map((p) => p.canvas.id)).toContain(mineA.id);
    expect((await call(c, "GET", base() + "/artifacts/" + mineA.id)).statusCode).toBe(404);
    expect((await call(a, "POST", base() + "/boards", { title: "Mine", kind: "class" })).statusCode).toBe(403);
  });
  it("lets everyone read a presentation board and only the chosen add to it", async () => {
    const ma = (await call(a, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id as string;
    const b = await board({ title: "Final presentation", kind: "presentation", writerIds: [ma] });
    const shared = (await ofBoard(a, b.id))!.canvas!;
    expect(shared.editable).toBe(true);
    expect((await draw(a, shared.id, "mine")).statusCode).toBe(200);
    expect((await ofBoard(c, b.id))!.canvas!.editable).toBe(false);
    expect((await draw(c, shared.id, "theirs")).statusCode).toBe(403);
    expect((await call(trainer, "PATCH", base() + "/boards/" + b.id, { everyoneAdds: true })).statusCode).toBe(200);
    expect((await draw(c, shared.id, "theirs")).statusCode).toBe(200);
    const listed = (await call(a, "GET", "/v1/creative/canvases?scope=organisation")).json()
      .canvases as CreativeCanvasEntry[];
    expect(listed.find((x) => x.id === shared.id)?.boardKind).toBe("presentation");
    // Removing a board keeps its canvas readable but not writable, and it leaves the lists.
    expect((await call(trainer, "PATCH", base() + "/boards/" + b.id, { archived: true })).statusCode).toBe(200);
    expect(await ofBoard(a, b.id)).toBeUndefined();
    expect((await draw(a, shared.id, "late")).statusCode).toBe(403);
  });
  it("copies files of one's canvas onto another canvas of the room", async () => {
    const mine = (await canvases(a)).mine!;
    const up = await upload(a, mine.id, Buffer.from("notes of a"), "notes.txt");
    expect(up.statusCode, up.body).toBe(201);
    const assetId = (up.json().assets as { id: string }[]).at(-1)!.id;
    const classCanvas = (await canvases(a)).classCanvas!;
    expect(
      (
        await call(a, "POST", base() + "/artifacts/" + classCanvas.id + "/board", {
          elements: [tile("foreign", assetId)],
          files: {},
        })
      ).statusCode,
    ).toBe(400);
    const copied = await call(a, "POST", base() + "/artifacts/" + classCanvas.id + "/assets/copy", {
      assetIds: [assetId],
    });
    expect(copied.statusCode, copied.body).toBe(200);
    const copy = copied.json().copies[assetId] as string;
    expect(copy).not.toBe(assetId);
    expect(
      (
        await call(a, "POST", base() + "/artifacts/" + classCanvas.id + "/board", {
          elements: [tile("pinned", copy)],
          files: {},
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await call(a, "POST", base() + "/artifacts/" + mine.id + "/assets/copy", { assetIds: [assetId] })).json().copies[
        assetId
      ],
    ).toBe(assetId);
    // b cannot read a's sketchbook in a closed room, so cannot copy from it.
    expect(
      (await call(b, "POST", base() + "/artifacts/" + classCanvas.id + "/assets/copy", { assetIds: [assetId] }))
        .statusCode,
    ).toBe(404);
  });
  it("submits chosen parts of one's canvas, with only their files, and takes feedback on a place of it", async () => {
    const mine = (await canvases(a)).mine!,
      url = base() + "/artifacts/" + mine.id;
    const up = await upload(a, mine.id, Buffer.from("study notes"), "notes.txt");
    expect(up.statusCode, up.body).toBe(201);
    const assetId = (up.json().assets as { id: string }[]).at(-1)!.id;
    const sheet = { ...stroke("sheet"), type: "frame", width: 1200, height: 850, name: "Sheet 1" };
    const onSheet = { ...stroke("on-sheet"), frameId: "sheet" },
      beside = { ...stroke("beside"), x: 5000 };
    expect(
      (
        await call(a, "POST", url + "/board", {
          elements: [sheet, onSheet, beside, { ...tile("pinned-a", assetId), x: 9000 }],
          files: {},
        })
      ).statusCode,
    ).toBe(200);
    const revision = (await call(a, "GET", url)).json().artifact.revision as number;
    expect((await call(a, "POST", url + "/versions", { revision, elementIds: ["nothing-here"] })).statusCode).toBe(400);
    const part = await call(a, "POST", url + "/versions", { revision, elementIds: ["sheet"], title: "Sheet 1" });
    expect(part.statusCode, part.body).toBe(201);
    const version = part.json().version as { id: string; title: string };
    expect(version.title).toBe("Sheet 1");
    const saved = (await call(a, "GET", url + "/versions/" + version.id)).json();
    expect((saved.content.elements as { id: string }[]).map((e) => e.id).sort()).toEqual(["on-sheet", "sheet"]);
    expect(saved.manifest).toHaveLength(0);
    const withFile = (await call(a, "POST", url + "/versions", { revision, elementIds: ["pinned-a"] })).json();
    expect(
      (await call(a, "GET", url + "/versions/" + withFile.version.id)).json().manifest.map((f: { id: string }) => f.id),
    ).toEqual([assetId]);
    // Only the canvas's own owner submits it; a place on it is marked in canvas coordinates.
    const reviewerId = await memberOf(trainer);
    const project = (await call(trainer, "POST", base() + "/projects", { title: "Studie", briefing: "" })).json()
      .project;
    const task = (
      await call(trainer, "POST", base() + "/projects/" + project.id + "/tasks", {
        title: "Blatt",
        description: "",
        reviewerId,
      })
    ).json().tasks[0];
    const submitted = await call(a, "POST", base() + "/projects/" + project.id + "/tasks/" + task.id + "/submissions", {
      requestId: crypto.randomUUID(),
      versionId: version.id,
      reviewerId,
      reflection: "",
      shareWithReviewer: true,
    });
    expect(submitted.statusCode, submitted.body).toBe(201);
    const place = { kind: "scene", x: -40, y: 20, width: 300, height: 200 };
    const marked = await call(trainer, "POST", base() + "/reviews/" + version.id + "/feedback", {
      body: "Hier die Schrift größer.",
      anchor: place,
    });
    expect(marked.statusCode, marked.body).toBe(201);
    expect(marked.json().feedback.at(-1).anchor).toEqual(place);
    expect(
      (
        await call(trainer, "POST", base() + "/reviews/" + version.id + "/feedback", {
          body: "x",
          anchor: { ...place, width: 0 },
        })
      ).statusCode,
    ).toBe(400);
    // A place on the canvas needs a saved canvas, not a document.
    const doc = (await call(a, "POST", base() + "/artifacts", { kind: "document", title: "Text" })).json().artifact;
    const docVersion = (
      await call(a, "POST", base() + "/artifacts/" + doc.id + "/versions", { revision: doc.revision })
    ).json().version;
    expect(
      (await call(a, "POST", base() + "/reviews/" + docVersion.id + "/feedback", { body: "x", anchor: place }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await call(a, "POST", base() + "/artifacts/" + doc.id + "/versions", {
          revision: doc.revision,
          elementIds: ["sheet"],
        })
      ).statusCode,
    ).toBe(400);
  });
  it("names a kept state and lets only the canvas's owner rename it, leaving the state as it was", async () => {
    const mine = (await canvases(a)).mine!,
      url = base() + "/artifacts/" + mine.id;
    expect((await draw(a, mine.id, "named-stroke")).statusCode).toBe(200);
    const revision = (await call(a, "GET", url)).json().artifact.revision as number;
    const kept = await call(a, "POST", url + "/versions", { revision, label: "Farbvariante blau" });
    expect(kept.statusCode, kept.body).toBe(201);
    const version = kept.json().version as { id: string; label: string | null; sha256: string; title: string };
    expect(version.label).toBe("Farbvariante blau");
    const renamed = await call(a, "PATCH", url + "/versions/" + version.id, { label: "Blau, mit Rahmen" });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(renamed.json().version).toMatchObject({
      label: "Blau, mit Rahmen",
      sha256: version.sha256,
      title: version.title,
    });
    expect(
      (await call(a, "GET", url + "/versions")).json().versions.find((v: { id: string }) => v.id === version.id).label,
    ).toBe("Blau, mit Rahmen");
    expect((await call(trainer, "PATCH", url + "/versions/" + version.id, { label: "Fremd" })).statusCode).toBe(404);
    expect((await call(a, "PATCH", url + "/versions/" + version.id, { label: "" })).json().version.label).toBeNull();
  });
  it("keeps files of up to 50 MB on a canvas", async () => {
    const mine = (await canvases(a)).mine!;
    const big = await upload(a, mine.id, Buffer.alloc(30 * 1024 * 1024, 1), "clip.mp4");
    expect(big.statusCode, big.body).toBe(201);
  }, 60000);
});
