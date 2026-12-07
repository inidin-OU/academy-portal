// Presentations, continued: Studio recordings and video links on slides, the slide assistant, a presentation
// shown through a course item, and what the overview shows. Its own file to keep presentations.test.ts small;
// every test signs up its own organisation (fixtures in presentations-fixtures.ts).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CanvasDeck } from "@academy/contracts";
import { reindexCourse } from "../src/ai/knowledge.js";
import { withTenant } from "../src/db/client.js";
import { addUser, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { mindmap, presentationFixtures } from "./presentations-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const { call } = presentationFixtures(() => ctx);

describe("presentations", () => {
  it("plays Studio recordings on slides as streams once ready, and keeps texts that come line by line", async () => {
    const owner = await signup(ctx.app);
    const canvas = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Studio" })).json()
      .presentation;
    const created = await call(owner, "POST", "/v1/videos", {
      filename: "rede.mp4",
      contentType: "video/mp4",
      sizeBytes: 1000,
      title: "Rede",
    });
    expect(created.statusCode, created.body).toBe(201);
    const asset = created.json().video.id as string;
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
      fill: null,
      shape: "rect",
    };
    const film = {
      id: "v1",
      type: "media",
      kind: "video",
      asset,
      x: 100,
      y: 100,
      w: 800,
      h: 450,
      rotation: 0,
      parent: "s1",
    };
    const doc = {
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [1, 2, 3].map((n) => ({
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: `Punkt ${n}` }] }],
          })),
        },
      ],
    };
    const points = {
      id: "t1",
      type: "text",
      x: 950,
      y: 100,
      w: 500,
      h: 400,
      rotation: 0,
      parent: "s1",
      text: "Punkt 1",
      doc,
      fontSize: 40,
      color: "#0f172a",
      align: "left",
      build: "lines",
      appear: 2,
    };
    const saved = await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, {
      deck: { version: 1, background: "#ffffff", items: [frame, film, points], path: ["s1"] },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().presentation.deck.items.find((i: { id: string }) => i.id === "t1")).toMatchObject({
      build: "lines",
      appear: 2,
    });
    // Still being prepared: no stream yet.
    expect(saved.json().presentation.videos[asset]).toMatchObject({ title: "Rede", playbackUrl: null });
    await ctx.services.sql`update video_assets set status = 'ready', hls_key = 'hls/master.m3u8' where id = ${asset}`;
    const ready = (await call(owner, "GET", `/v1/presentations/${canvas.id}`)).json().presentation;
    expect(ready.videos[asset]).toMatchObject({ status: "ready" });
    expect(ready.videos[asset].playbackUrl).toMatch(/^\/v1\/media\/[^/]+\/hls\/master\.m3u8$/);
    // A sound or film is a file of the deck or a recording, not both and not neither.
    const both = await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, {
      deck: {
        version: 1,
        background: "#ffffff",
        items: [frame, { ...film, file: "abcdefghijklmnopqr.mp4" }],
        path: ["s1"],
      },
    });
    expect(both.statusCode).toBe(400);
    const { asset: _gone, ...neither } = film;
    expect(
      (
        await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, {
          deck: { version: 1, background: "#ffffff", items: [frame, neither], path: ["s1"] },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("tells how far a recording on a slide is prepared, may skip its transcript, and takes YouTube and Vimeo links", async () => {
    const owner = await signup(ctx.app);
    const canvas = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Clips" })).json()
      .presentation;
    const created = await call(owner, "POST", "/v1/videos", {
      filename: "clip.mp4",
      contentType: "video/mp4",
      sizeBytes: 1000,
      title: "Clip",
      transcribe: false,
    });
    expect(created.statusCode, created.body).toBe(201);
    const asset = created.json().video.id as string;
    const [row] = await ctx.services.sql<
      { transcribe: boolean }[]
    >`select transcribe from video_assets where id = ${asset}`;
    expect(row!.transcribe).toBe(false);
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
      fill: null,
      shape: "rect",
    };
    const clip = {
      id: "v1",
      type: "media",
      kind: "video",
      asset,
      x: 100,
      y: 100,
      w: 800,
      h: 450,
      rotation: 0,
      parent: "s1",
    };
    const tube = {
      id: "y1",
      type: "media",
      kind: "video",
      embed: { provider: "youtube", id: "dQw4w9WgXcQ" },
      x: 950,
      y: 100,
      w: 500,
      h: 280,
      rotation: 0,
      parent: "s1",
    };
    const deck = { version: 1, background: "#ffffff", items: [frame, clip, tube], path: ["s1"] };
    const saved = await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, { deck });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().presentation.videos[asset]).toMatchObject({ status: "uploading", progress: null, step: null });
    // Converted, not yet the rest: most of the way, without a transcript step to wait for.
    await ctx.services.sql`update video_assets set status = 'processing' where id = ${asset}`;
    await ctx.services
      .sql`insert into media_jobs (tenant_id, video_asset_id, status, completed_steps) values (${owner.user.tenantId}, ${asset}, 'running', ${["probe", "transcode"]})`;
    const busy = (await call(owner, "GET", `/v1/presentations/${canvas.id}`)).json().presentation.videos[asset];
    expect(busy).toMatchObject({ status: "processing", step: "thumbnail" });
    expect(busy.progress).toBeGreaterThan(80);
    expect(busy.progress).toBeLessThan(100);
    // A link is the only source of its item.
    const both = { ...tube, embed: tube.embed, asset };
    expect(
      (await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, { deck: { ...deck, items: [frame, both] } }))
        .statusCode,
    ).toBe(400);
    const odd = { ...tube, embed: { provider: "youtube", id: "<script>" } };
    expect(
      (await call(owner, "PATCH", `/v1/presentations/${canvas.id}`, { deck: { ...deck, items: [frame, odd] } }))
        .statusCode,
    ).toBe(400);
  });

  it("answers in the slide assistant with facts and actions on existing slides only, and records the use", async () => {
    const owner = await signup(ctx.app);
    const canvas = (
      await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Erste Hilfe", deck: mindmap })
    ).json().presentation;
    const ask = (text: string, extra: object = {}) =>
      call(owner, "POST", `/v1/presentations/${canvas.id}/assistant`, {
        mode: "propose",
        messages: [{ role: "user", text }],
        ...extra,
      });
    const facts = await ask("Sammle Fakten zur Wiederbelebung");
    expect(facts.statusCode, facts.body).toBe(200);
    expect(facts.json().facts.length).toBeGreaterThan(0);
    expect(facts.json().actions).toEqual([]);
    const onSlide = (await ask("Mach daraus Stichpunkte auf Folie 2", { slide: 1 })).json();
    expect(onSlide.actions).toEqual([
      expect.objectContaining({ type: "add_text", slide: 2, bullets: ["First point", "Second point"] }),
    ]);
    // A slide that does not exist is not acted on.
    expect((await ask("Stichpunkte auf Folie 9")).json().actions).toEqual([]);
    expect((await ask("Erzeuge ein Bild für Folie 2")).json().actions).toEqual([
      expect.objectContaining({ type: "propose_image", slide: 2 }),
    ]);
    expect((await ask("Mach eine Tabelle auf Folie 2")).json().actions).toEqual([
      expect.objectContaining({
        type: "add_table",
        slide: 2,
        table: [
          ["Year", "Cases"],
          ["2024", "12"],
          ["2025", "9"],
        ],
      }),
    ]);
    const [usage] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'slide_assistant'`;
    expect(usage!.n).toBe(5);
    // Learners don't get the assistant; pictures need a connected generator.
    const learner = await addUser(ctx.app, owner, "student");
    expect(
      (
        await call(learner, "POST", `/v1/presentations/${canvas.id}/assistant`, {
          messages: [{ role: "user", text: "Hallo" }],
        })
      ).statusCode,
    ).toBe(403);
    const image = await call(owner, "POST", `/v1/presentations/${canvas.id}/images/generate`, {
      prompt: "Ein Verbandskasten",
    });
    expect(image.statusCode).toBe(409);
    expect(image.json().error).toBe("not_connected");
  });

  it("keeps deck research read-only and sends the current trainer request separately from its reference material", async () => {
    const owner = await signup(ctx.app);
    const canvas = (
      await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Garden design", deck: mindmap })
    ).json().presentation;
    const path = `/v1/presentations/${canvas.id}/assistant`;
    const messages = [
      { role: "assistant", text: "Earlier notes about plants" },
      { role: "user", text: "Facts about the picture on slide 2" },
    ];
    const spy = vi.spyOn(ctx.services.ai.llm.fallback!, "generateJson");
    try {
      for (const mode of [undefined, "research"]) {
        const answer = await call(owner, "POST", path, { messages, ...(mode ? { mode } : {}) });
        expect(answer.statusCode, answer.body).toBe(200);
        expect(answer.json()).toMatchObject({ facts: ["First fact.", "Second fact."], actions: [] });
      }
      const request = spy.mock.lastCall?.[0];
      expect(request?.prompt).toBe(messages[1]?.text);
      expect(request?.sources).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ uri: "editor:deck", text: expect.stringContaining("Garden design") }),
          expect.objectContaining({
            uri: "editor:history",
            text: expect.stringContaining("Earlier notes about plants"),
          }),
        ]),
      );
      const invalid = await call(owner, "POST", path, { mode: "propose", messages: messages.slice(0, 1) });
      expect(invalid.statusCode, invalid.body).toBe(400);
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("shows a presentation to learners through a published course item, indexes its text, and protects it from deletion", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const p = (
      await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Erste Hilfe", deck: mindmap })
    ).json().presentation;
    const { course, module } = await draftCourse(ctx.app, owner.token, "Erste Hilfe");

    expect(
      (
        await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
          type: "presentation",
          title: "X",
          content: { presentationId: crypto.randomUUID() },
        })
      ).statusCode,
    ).toBe(400);
    const lo = (
      await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "presentation",
        title: "Überblick",
        content: { presentationId: p.id },
      })
    ).json().learningObject;
    expect(lo).toMatchObject({ type: "presentation", content: { presentationId: p.id } });

    // Not yet published: learners can't open it.
    expect((await call(learner, "GET", `/v1/presentations/${p.id}`)).statusCode).toBe(404);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    const seen = (await call(learner, "GET", `/v1/presentations/${p.id}`)).json().presentation;
    expect(seen).toMatchObject({ id: p.id, slideCount: 3, usedIn: [] });
    // Speaker notes are for trainers: learners get the deck without them, trainers with them.
    const notesOf = (deck: { items: { type: string; notes?: string }[] }) =>
      deck.items.filter((i) => i.type === "frame").map((i) => i.notes);
    expect(notesOf(seen.deck)).toEqual(["", ""]);
    expect(notesOf((await call(owner, "GET", `/v1/presentations/${p.id}`)).json().presentation.deck)).toContain(
      "Begrüßung und Überblick",
    );

    const listed = (await call(owner, "GET", "/v1/presentations")).json().presentations[0];
    expect(listed.usedIn).toEqual([
      { learningObjectId: lo.id, title: "Überblick", courseId: course.id, courseTitle: "Erste Hilfe" },
    ]);
    expect((await call(owner, "DELETE", `/v1/presentations/${p.id}`)).statusCode).toBe(409);

    await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
    const chunks = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx<{ text: string }[]>`select text from knowledge_chunks where learning_object_id = ${lo.id}`,
    );
    expect(chunks.map((c) => c.text).join("\n")).toContain("Notruf absetzen");
    expect(chunks.map((c) => c.text).join("\n")).toContain("Wer, wo, was, wie viele?");
    // ...and the AI mentor doesn't know them either.
    expect(chunks.map((c) => c.text).join("\n")).not.toContain("Begrüßung und Überblick");

    expect((await call(owner, "DELETE", `/v1/learning-objects/${lo.id}`)).statusCode).toBe(204);
    // The published course's version holds it: it stays as evidence of what was learned (ADR 0040).
    const kept = await call(owner, "DELETE", `/v1/presentations/${p.id}`);
    expect(kept.statusCode).toBe(409);
    expect(kept.json().error).toBe("in_course_version");
    expect((await call(owner, "GET", `/v1/presentations/${p.id}`)).statusCode).toBe(200);
  });
});
describe("what a presentation has", () => {
  it("shows in the overview what each presentation has, the avatar videos made from it included", async () => {
    const owner = await signup(ctx.app);
    const narrated: CanvasDeck = {
      version: 1,
      background: "#ffffff",
      narrationMuted: true,
      items: [
        {
          id: "s1",
          type: "frame",
          x: 0,
          y: 0,
          w: 1600,
          h: 900,
          rotation: 0,
          title: "Eins",
          notes: "",
          script: "Hallo.",
          fill: null,
          shape: "rect",
        },
        {
          id: "narration-s1",
          type: "media",
          kind: "audio",
          file: "AAAAAAAAAAAAAAAAAAAAAAAA.mp3",
          autoplay: true,
          loop: false,
          x: 10,
          y: 800,
          w: 50,
          h: 50,
          rotation: 0,
          parent: "s1",
        },
        {
          id: "s2",
          type: "frame",
          x: 2000,
          y: 0,
          w: 1600,
          h: 900,
          rotation: 0,
          title: "Zwei",
          notes: "",
          fill: null,
          shape: "rect",
        },
      ],
      path: ["s1", "s2"],
    };
    const p = (
      await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Vertont", deck: narrated })
    ).json().presentation;
    expect(p.features).toMatchObject({ narration: 1, narrationMuted: true, script: 1, presenter: false, videos: 0 });
    await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId },
      (tx) => tx`
      insert into avatar_jobs (tenant_id, provider, kind, title, request, status, created_by)
      values (${owner.user.tenantId}, 'synthesia', 'slides', 'Vertont', ${tx.json({ kind: "slides", presentationId: p.id })}, 'done', ${owner.user.id}),
             (${owner.user.tenantId}, 'heygen', 'agent', 'Vertont (Agent)', ${tx.json({ kind: "agent", slideImages: { presentationId: p.id, images: [] } })}, 'done', ${owner.user.id}),
             (${owner.user.tenantId}, 'heygen', 'slides', 'Läuft noch', ${tx.json({ kind: "slides", presentationId: p.id })}, 'running', ${owner.user.id})
    `,
    );
    const listed = (await call(owner, "GET", "/v1/presentations"))
      .json()
      .presentations.find((x: { id: string }) => x.id === p.id);
    expect(listed.features).toMatchObject({ narration: 1, narrationMuted: true, videos: 2 });
    expect((await call(owner, "GET", `/v1/presentations/${p.id}`)).json().presentation.features.videos).toBe(2);
  });
});
