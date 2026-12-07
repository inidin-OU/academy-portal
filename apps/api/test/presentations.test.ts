// Presentations: canvas decks with rich text, tables, connectors and large imports, PDF files and pictures,
// media on slides. Recordings on slides, the slide assistant, course items and the overview are in
// presentations-recordings.test.ts; the shared deck and helpers in presentations-fixtures.ts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reindexCourse } from "../src/ai/knowledge.js";
import { withTenant } from "../src/db/client.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { PDF, PNG, mindmap, presentationFixtures } from "./presentations-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const { call, raw } = presentationFixtures(() => ctx);

describe("presentations", () => {
  it("creates, edits and validates canvas decks", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "POST", "/v1/presentations", { kind: "canvas", title: "Nope" })).statusCode).toBe(403);

    const created = await call(owner, "POST", "/v1/presentations", {
      kind: "canvas",
      title: "Erste Hilfe",
      deck: mindmap,
    });
    expect(created.statusCode).toBe(201);
    const p = created.json().presentation;
    expect(p).toMatchObject({
      kind: "canvas",
      title: "Erste Hilfe",
      slideCount: 3,
      hasFile: false,
      fileUrl: null,
      usedIn: [],
    });
    expect(p.deck.items).toHaveLength(3);

    // The path may only visit frames that exist.
    const bad = await call(owner, "PATCH", `/v1/presentations/${p.id}`, { deck: { ...mindmap, path: ["t1"] } });
    expect(bad.statusCode).toBe(400);
    const dup = await call(owner, "PATCH", `/v1/presentations/${p.id}`, {
      deck: { ...mindmap, items: [...mindmap.items, mindmap.items[0]] },
    });
    expect(dup.statusCode).toBe(400);

    const renamed = (
      await call(owner, "PATCH", `/v1/presentations/${p.id}`, {
        title: "Erste Hilfe kompakt",
        deck: { ...mindmap, path: ["center", "a"] },
      })
    ).json().presentation;
    expect(renamed).toMatchObject({ title: "Erste Hilfe kompakt", slideCount: 2 });
    expect(
      (await call(owner, "GET", "/v1/presentations")).json().presentations.map((x: { id: string }) => x.id),
    ).toEqual([p.id]);
  });

  it("keeps rich text on the canvas, refuses unknown markup, and indexes its words", async () => {
    const owner = await signup(ctx.app);
    const doc = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1, textAlign: "center" },
          content: [{ type: "text", text: "Stabile Seitenlage" }],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: "Atmung prüfen",
                      marks: [{ type: "bold" }, { type: "textStyle", attrs: { color: "#dc2626", fontSize: "1.5em" } }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const text = {
      id: "rt",
      type: "text",
      x: 0,
      y: 0,
      w: 800,
      h: 400,
      rotation: 0,
      text: "",
      doc,
      fontSize: 40,
      color: "#0f172a",
      align: "left",
    };
    const deck = { ...mindmap, items: [...mindmap.items, text] };
    const created = await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Rich", deck });
    expect(created.statusCode).toBe(201);
    const p = created.json().presentation;
    expect(p.deck.items.find((i: { id: string }) => i.id === "rt").doc).toEqual(doc);

    const script = {
      ...text,
      doc: { type: "doc", content: [{ type: "iframe", attrs: { src: "https://evil.example" } }] },
    };
    expect(
      (
        await call(owner, "PATCH", `/v1/presentations/${p.id}`, {
          deck: { ...mindmap, items: [...mindmap.items, script] },
        })
      ).statusCode,
    ).toBe(400);

    const { course, module } = await draftCourse(ctx.app, owner.token, "Rich");
    const lo = (
      await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "presentation",
        title: "Folien",
        content: { presentationId: p.id },
      })
    ).json().learningObject;
    await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
    const chunks = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx<{ text: string }[]>`select text from knowledge_chunks where learning_object_id = ${lo.id}`,
    );
    expect(chunks.map((c) => c.text).join("\n")).toContain("Atmung prüfen");
  });

  it("keeps tables on slides, refuses oversized ones, and indexes their cells", async () => {
    const owner = await signup(ctx.app);
    const table = {
      id: "tb",
      type: "table",
      x: 2050,
      y: -300,
      w: 700,
      h: 200,
      rotation: 0,
      parent: "a",
      appear: 1,
      build: "lines",
      rows: [
        ["Jahr", "Einsätze"],
        ["2024", "12"],
        ["2025", "9"],
      ],
      widths: [2, 1],
      header: true,
      stripes: true,
      fontSize: 24,
      color: "#0f172a",
      accent: "#0ea5e9",
    };
    const created = await call(owner, "POST", "/v1/presentations", {
      kind: "canvas",
      title: "Tabelle",
      deck: { ...mindmap, items: [...mindmap.items, table] },
    });
    expect(created.statusCode, created.body).toBe(201);
    const p = created.json().presentation;
    expect(p.deck.items.find((i: { id: string }) => i.id === "tb")).toMatchObject({
      rows: table.rows,
      widths: [2, 1],
      build: "lines",
    });

    const tooWide = { ...table, rows: [Array.from({ length: 21 }, () => "x")] };
    expect(
      (
        await call(owner, "PATCH", `/v1/presentations/${p.id}`, {
          deck: { ...mindmap, items: [...mindmap.items, tooWide] },
        })
      ).statusCode,
    ).toBe(400);

    const { course, module } = await draftCourse(ctx.app, owner.token, "Tabelle");
    const lo = (
      await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "presentation",
        title: "Folien",
        content: { presentationId: p.id },
      })
    ).json().learningObject;
    await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
    const chunks = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx<{ text: string }[]>`select text from knowledge_chunks where learning_object_id = ${lo.id}`,
    );
    expect(chunks.map((c) => c.text).join("\n")).toContain("2024 | 12");
  });

  it("keeps connectors and links between slides, and only to slides", async () => {
    const owner = await signup(ctx.app);
    const line = {
      id: "c1",
      type: "shape",
      shape: "line",
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      rotation: 0,
      fill: null,
      stroke: "#99f6e4",
      flip: false,
      from: "center",
      to: "a",
    };
    const linked = { ...mindmap.items[2], link: "a" };
    const deck = { ...mindmap, items: [line, mindmap.items[0], mindmap.items[1], linked] };
    const created = await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Verbunden", deck });
    expect(created.statusCode).toBe(201);
    const items = created.json().presentation.deck.items;
    expect(items.find((i: { id: string }) => i.id === "c1")).toMatchObject({ from: "center", to: "a" });
    expect(items.find((i: { id: string }) => i.id === "t1")).toMatchObject({ link: "a" });

    const toText = await call(owner, "POST", "/v1/presentations", {
      kind: "canvas",
      title: "Falsch",
      deck: { ...deck, items: [mindmap.items[0], mindmap.items[1], { ...linked, link: "t1" }] },
    });
    expect(toText.statusCode).toBe(400);
    const dangling = await call(owner, "POST", "/v1/presentations", {
      kind: "canvas",
      title: "Falsch",
      deck: { ...deck, items: [{ ...line, to: "gone" }, ...mindmap.items] },
    });
    expect(dangling.statusCode).toBe(400);
  });

  it("takes large decks, like imported PowerPoint files", async () => {
    const owner = await signup(ctx.app);
    const p = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Groß" })).json().presentation;
    const frames = Array.from({ length: 350 }, (_, i) => ({
      id: `f${i}`,
      type: "frame",
      x: i * 1800,
      y: 0,
      w: 1600,
      h: 900,
      rotation: 0,
      title: `${i + 1}`,
      notes: "",
      fill: null,
      shape: "rect",
    }));
    const texts = Array.from({ length: 1500 }, (_, i) => ({
      id: `t${i}`,
      type: "text",
      x: (i % 350) * 1800 + 100,
      y: 100,
      w: 1400,
      h: 200,
      rotation: 0,
      text: "Erste Hilfe ".repeat(70),
      fontSize: 40,
      color: "#0f172a",
      align: "left",
    }));
    const deck = { version: 1, background: "#ffffff", items: [...frames, ...texts], path: frames.map((f) => f.id) };
    expect(JSON.stringify({ deck }).length).toBeGreaterThan(1024 * 1024);
    const res = await call(owner, "PATCH", `/v1/presentations/${p.id}`, { deck });
    expect(res.statusCode).toBe(200);
    expect(res.json().presentation.slideCount).toBe(350);
  }, 60_000);

  it("stores a PDF and pictures behind signed addresses", async () => {
    const owner = await signup(ctx.app);
    const p = (await call(owner, "POST", "/v1/presentations", { kind: "pdf", title: "Folien" })).json().presentation;
    expect(
      (await raw(owner, "PUT", `/v1/presentations/${p.id}/file`, Buffer.from("<html></html>"), "application/pdf"))
        .statusCode,
    ).toBe(415);

    const uploaded = (await raw(owner, "PUT", `/v1/presentations/${p.id}/file`, PDF, "application/pdf")).json()
      .presentation;
    expect(uploaded.hasFile).toBe(true);
    const file = await ctx.app.inject({ method: "GET", url: uploaded.fileUrl, headers: bearer(owner.token) });
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    expect(file.rawPayload.equals(PDF)).toBe(true);
    const pages = (
      await call(owner, "PATCH", `/v1/presentations/${p.id}`, { pages: [{ text: "Titel" }, { text: "Ablauf" }] })
    ).json().presentation;
    expect(pages.slideCount).toBe(2);

    // A presentation token opens nothing else, and a tampered one nothing at all.
    const token = uploaded.fileUrl.split("/")[3];
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/media/${token}/thumb.jpg`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: uploaded.fileUrl.replace(token, `${token}x`),
          headers: bearer(owner.token),
        })
      ).statusCode,
    ).toBe(403);

    const canvas = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Bilder" })).json()
      .presentation;
    expect(
      (await raw(owner, "POST", `/v1/presentations/${canvas.id}/images`, Buffer.from("nope"), "image/png")).statusCode,
    ).toBe(415);
    const { image } = (await raw(owner, "POST", `/v1/presentations/${canvas.id}/images`, PNG, "image/png")).json();
    expect(image).toMatch(/^[\w-]+\.png$/);
    const pic = await ctx.app.inject({
      method: "GET",
      url: `${canvas.imageBase}${image}`,
      headers: bearer(owner.token),
    });
    expect(pic.headers["content-type"]).toBe("image/png");
    expect(pic.rawPayload.equals(PNG)).toBe(true);
  });

  it("keeps media, placeholders, boards, slide membership and clicks, and serves films in ranges", async () => {
    const owner = await signup(ctx.app);
    const canvas = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Medien" })).json()
      .presentation;
    expect(
      (await raw(owner, "POST", `/v1/presentations/${canvas.id}/media`, Buffer.from("not a film at all"), "video/mp4"))
        .statusCode,
    ).toBe(415);
    const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(200, 3)]);
    const film = await raw(owner, "POST", `/v1/presentations/${canvas.id}/media`, MP4, "video/mp4");
    expect(film.statusCode, film.body).toBe(201);
    expect(film.json()).toMatchObject({ kind: "video" });
    expect(film.json().file).toMatch(/^[\w-]+\.mp4$/);
    const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(100, 1)]);
    expect((await raw(owner, "POST", `/v1/presentations/${canvas.id}/media`, MP3, "audio/mpeg")).json()).toMatchObject({
      kind: "audio",
    });

    const url = `${canvas.imageBase}${film.json().file}`;
    const whole = await ctx.app.inject({ method: "GET", url, headers: bearer(owner.token) });
    expect(whole.headers["content-type"]).toBe("video/mp4");
    expect(whole.headers["accept-ranges"]).toBe("bytes");
    expect(whole.rawPayload.equals(MP4)).toBe(true);
    const part = await ctx.app.inject({ method: "GET", url, headers: { ...bearer(owner.token), range: "bytes=4-11" } });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe(`bytes 4-11/${MP4.length}`);
    expect(part.rawPayload.toString("latin1")).toBe("ftypisom");
    expect(
      (await ctx.app.inject({ method: "GET", url, headers: { ...bearer(owner.token), range: "bytes=9999-" } }))
        .statusCode,
    ).toBe(416);

    const frame = {
      id: "s1",
      type: "frame",
      x: 0,
      y: 0,
      w: 1600,
      h: 900,
      rotation: 0,
      title: "Eins",
      notes: "",
      fill: "#e0f2fe",
      shape: "rect",
    };
    const deck = {
      version: 1,
      background: "#ffffff",
      items: [
        frame,
        {
          id: "m1",
          type: "media",
          kind: "video",
          file: film.json().file,
          x: 100,
          y: 100,
          w: 800,
          h: 450,
          rotation: 0,
          parent: "s1",
          appear: 1,
          effect: "fade",
        },
        { id: "p1", type: "slot", accept: "image", x: 950, y: 100, w: 500, h: 400, rotation: 0, parent: "s1" },
        {
          id: "b1",
          type: "board",
          source: "whiteboard",
          ref: "00000000-0000-4000-8000-000000000000",
          title: "Skizze",
          image: "abcdefghijklmnopqr.png",
          x: 100,
          y: 600,
          w: 400,
          h: 200,
          rotation: 0,
          parent: "s1",
          appear: 1,
          disappear: 2,
        },
      ],
      path: ["s1"],
    };
    const saved = await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, { deck });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().presentation.deck.items.find((i: { id: string }) => i.id === "m1")).toMatchObject({
      parent: "s1",
      appear: 1,
      autoplay: true,
      loop: false,
    });
    // Membership points at frames only, and nothing disappears before it appeared.
    const bad = (patch: object) =>
      call(owner, "PATCH", `/v1/presentations/${canvas.id}`, {
        deck: { ...deck, items: [frame, { ...deck.items[2], ...patch }] },
      });
    expect((await bad({ parent: "nowhere" })).statusCode).toBe(400);
    expect((await bad({ parent: "p1" })).statusCode).toBe(400);
    expect((await bad({ appear: 2, disappear: 2 })).statusCode).toBe(400);
  });
});
