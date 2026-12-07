// A presentation made into a video by Synthesia, HeyGen or HeyGen's Video Agent, slide texts suggested from
// the slides, and a video uploaded from a provider's own web app. One part of the integrations tests (see
// integrations.test.ts).
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AvatarJobRunner } from "../src/integrations/jobs.js";
import type { MediaPipeline } from "../src/media/pipeline.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Our media proxy address (ADR 0336). */
const PROXIED = /\/v1\/media-proxy\/[A-Za-z0-9_-]{43}$/;
import { FIXTURE_VTT, fixtureVideo, parkLeftoverJobs, pipelineFor } from "./media-helpers.js";

/** Requests the fake providers received, and the state of their "renders". */
const seen: { method: string; url: string; headers: IncomingMessage["headers"]; body: string }[] = [];
const done = new Set<string>();
let video: Buffer;
let base = "";

/** One fake server for HeyGen and Synthesia (distinct paths), plus the files they "made". */
function fakeProviders(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      const url = req.url!;
      // Files the providers made.
      if (url === "/files/video.mp4") {
        res.writeHead(200, { "content-type": "video/mp4", "content-length": String(video.length) });
        return res.end(video);
      }
      if (url === "/files/sub.vtt") return res.writeHead(200, { "content-type": "text/vtt" }).end(FIXTURE_VTT);
      // HeyGen v3.
      if (url.startsWith("/v3/")) {
        if (req.headers["x-api-key"] !== "hg_good_key_123456")
          return json(401, { error: { code: "unauthorized", message: "invalid api key" } });
        if (url === "/v3/users/me") return json(200, { data: { name: "Erste-Hilfe GmbH" } });
        if (url === "/v3/webhooks/endpoints") return json(200, { data: { endpoint_id: "wh_1", secret: "hg_secret" } });
        if (url === "/v3/videos" && req.method === "POST") return json(200, { data: { video_id: "hv_1" } });
        if (url === "/v3/assets")
          return json(200, { data: { asset_id: `asset_${seen.filter((r) => r.url === "/v3/assets").length}` } });
        if (url === "/v3/video-agents" && req.method === "POST")
          return json(200, { data: { session_id: "sess_1", status: "generating", video_id: null, created_at: 1 } });
        if (url.startsWith("/v3/video-agents/styles"))
          return json(200, {
            data: [{ style_id: "st_clean", name: "Clean corporate", thumbnail_url: `${base}/st.jpg` }],
            has_more: false,
          });
        if (url.startsWith("/v3/avatars/looks")) {
          // The account's own looks (ADR 0288 asks for them to know which need a consent).
          if (url.includes("ownership=private"))
            return json(200, {
              data: [{ id: "look_2", name: "Mein Zwilling", avatar_type: "digital_twin" }],
              has_more: false,
              next_token: null,
            });
          // Two pages: the gallery's first page, then the rest (searching needs all of them).
          if (url.includes("token=page2")) {
            return json(200, {
              data: [
                {
                  id: "look_3",
                  name: "Ben im Studio",
                  avatar_type: "studio_avatar",
                  gender: "male",
                  tags: ["business"],
                },
                {
                  id: "look_4",
                  name: "Zoë am Whiteboard",
                  avatar_type: "studio_avatar",
                  gender: "female",
                  tags: ["teacher", "classroom"],
                },
              ],
              has_more: false,
              next_token: null,
            });
          }
          return json(200, {
            data: [
              {
                id: "look_1",
                name: "Anna im Büro",
                avatar_type: "studio_avatar",
                preview_image_url: `${base}/a.jpg`,
                gender: "female",
                default_voice_id: "voice_1",
              },
              { id: "look_2", name: "Mein Zwilling", avatar_type: "digital_twin", preview_image_url: null },
            ],
            has_more: true,
            next_token: "page2",
          });
        }
        if (url.startsWith("/v3/voices") && url.includes("type=private"))
          return json(200, { data: [], has_more: false, next_token: null });
        if (url.startsWith("/v3/voices"))
          return json(200, {
            data: [
              {
                voice_id: "voice_1",
                name: "Anna",
                language: "German",
                gender: "female",
                preview_audio_url: `${base}/v.mp3`,
              },
            ],
            has_more: false,
            next_token: null,
          });
        if (url === "/v3/templates/tpl_1")
          return json(200, {
            data: {
              template_id: "tpl_1",
              name: "Begrüßung",
              variables: { first_name: { name: "first_name", type: "text", properties: { content: "Max" } } },
            },
          });
        if (url.startsWith("/v3/templates"))
          return json(200, {
            data: [{ template_id: "tpl_1", name: "Begrüßung", thumbnail_image_url: null }],
            has_more: false,
          });
        if (url === "/v3/video-translations") return json(200, { data: { video_translation_ids: ["tr_de", "tr_fr"] } });
        const v = /^\/v3\/videos\/(\w+)$/.exec(url);
        if (v) {
          return json(200, {
            data: done.has(v[1]!)
              ? { status: "completed", video_url: `${base}/files/video.mp4`, subtitle_url: `${base}/files/sub.vtt` }
              : { status: "processing" },
          });
        }
        const t = /^\/v3\/video-translations\/tr_(\w+)$/.exec(url);
        if (t) {
          return json(200, {
            data: {
              status: "completed",
              output_language: t[1] === "de" ? "German" : "French",
              video_url: `${base}/files/video.mp4`,
              vtt_caption_url: `${base}/files/sub.vtt`,
            },
          });
        }
      }
      // LiveAvatar.
      if (url.startsWith("/v1/")) {
        if (req.headers["x-api-key"] !== "la_good_key_123456")
          return json(401, { code: 401, message: "Invalid API key" });
        const wrap = (data: unknown) => json(200, { code: 100, data, message: "ok" });
        if (url.startsWith("/v1/avatars/public")) {
          return wrap({
            count: 2,
            next: null,
            results: [
              {
                id: "la-avatar-1",
                name: "Wayne",
                status: "ACTIVE",
                preview_url: `${base}/w.jpg`,
                default_voice: { id: "la-voice-1", name: "Wayne" },
              },
              { id: "la-avatar-2", name: "Broken", status: "FAILED" },
            ],
          });
        }
        // The account's own avatars: none.
        if (url.startsWith("/v1/avatars?")) return wrap({ count: 0, next: null, results: [] });
        if (url.startsWith("/v1/voices"))
          return wrap({
            count: 1,
            next: null,
            results: [{ id: "la-voice-1", name: "Wayne", language: "en", gender: "male" }],
          });
        if (url === "/v1/contexts" && req.method === "POST") return wrap({ id: "ctx-1" });
        if (url === "/v1/contexts/ctx-1" && req.method === "PATCH") return wrap({ id: "ctx-1" });
        if (url === "/v1/sessions/token")
          return wrap({ session_id: `la-session-${seen.length}`, session_token: "la-session-token" });
        if (url === "/v1/sessions/stop") return wrap(null);
      }
      // Synthesia v2.
      if (url.startsWith("/v2/")) {
        if (req.headers.authorization !== "sy_good_key_123456") return json(401, { error: "Unauthorized" });
        if (url === "/v2/videos?limit=1") return json(200, { videos: [] });
        if (url === "/v2/webhooks") return json(200, { id: "sw_1", secret: "sy_secret" });
        if (url === "/v2/assets" && req.method === "POST")
          return json(201, { id: `sa_${seen.filter((r) => r.url === "/v2/assets").length}` });
        if (url === "/v2/videos" && req.method === "POST") return json(201, { id: "sv_1" });
        if (url === "/v2/videos/sv_1") {
          return json(
            200,
            done.has("sv_1")
              ? {
                  id: "sv_1",
                  status: "complete",
                  download: `${base}/files/video.mp4`,
                  captions: { vtt: `${base}/files/sub.vtt` },
                }
              : { id: "sv_1", status: "in_progress" },
          );
        }
      }
      json(404, { error: "not found" });
    });
  });
}

let server: Server;
let ctx: TestContext;
let runner: AvatarJobRunner;
// oxlint-disable-next-line eslint/no-unused-vars -- set in beforeAll; this part drains no videos.
let pipeline: MediaPipeline;

beforeAll(async () => {
  video = await fixtureVideo();
  server = fakeProviders();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const aiVideo = {
    heygenUrl: base,
    synthesiaUrl: base,
    synthesiaUploadUrl: base,
    synthesiaDeveloperUrl: base,
    liveAvatarUrl: base,
    workers: 0,
  };
  // The fake providers run here: the media proxy may fetch their previews (tests only).
  ctx = await createTestApp({ aiVideo, mediaProxy: { hosts: ["127.0.0.1"], allowHttp: true, allowPrivate: true } });
  const config = { ...loadConfig(), logLevel: "silent" as const, aiVideo };
  runner = new AvatarJobRunner({
    sql: ctx.services.sql,
    store: ctx.services.store,
    keyring: ctx.services.keyring,
    config,
    log: { info: () => {}, error: () => {} },
  });
  pipeline = pipelineFor(ctx.services);
  await parkLeftoverJobs(ctx.services.sql);
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

/** Runs AI video jobs until none is due now. */
async function runJobs() {
  let n = 0;
  while (n < 20 && (await runner.processNext())) n++;
  return n;
}

describe("presentation as a video", () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
  const deck = {
    version: 1,
    background: "#ffffff",
    items: [
      {
        id: "s1",
        type: "frame",
        x: 0,
        y: 0,
        w: 1600,
        h: 900,
        rotation: 0,
        title: "Notruf",
        notes: "Trainer: langsam sprechen",
        script: "Wählen Sie die 112.",
        fill: null,
        shape: "rect",
      },
      {
        id: "t1",
        type: "text",
        x: 100,
        y: 100,
        w: 800,
        h: 200,
        rotation: 0,
        parent: "s1",
        text: "Wer, wo, was?",
        fontSize: 48,
        color: "#0f172a",
        align: "left",
      },
      {
        id: "s2",
        type: "frame",
        x: 2000,
        y: 0,
        w: 1600,
        h: 900,
        rotation: 0,
        title: "Seitenlage",
        notes: "",
        fill: null,
        shape: "rect",
      },
      {
        id: "t2",
        type: "text",
        x: 2100,
        y: 100,
        w: 800,
        h: 200,
        rotation: 0,
        parent: "s2",
        text: "Kopf überstrecken. Mund nach unten.",
        fontSize: 48,
        color: "#0f172a",
        align: "left",
      },
      {
        id: "s3",
        type: "frame",
        x: 4000,
        y: 0,
        w: 1600,
        h: 900,
        rotation: 0,
        title: "Ende",
        notes: "Fragen?",
        fill: null,
        shape: "rect",
      },
    ],
    path: ["s1", "s2", "s3"],
  };
  async function setup() {
    const owner = await signup(ctx.app);
    const p = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Erste Hilfe", deck })).json()
      .presentation;
    const picture = async () =>
      (
        await ctx.app.inject({
          method: "POST",
          url: `/v1/presentations/${p.id}/images`,
          headers: { ...bearer(owner.token), "content-type": "image/png" },
          payload: PNG,
        })
      ).json().image as string;
    const images = [await picture(), await picture(), await picture()];
    return { owner, p, images };
  }
  const slidesOf = (images: string[]) =>
    images.map((image, i) => ({
      image,
      script: ["Wählen Sie die 112.", "Legen Sie die Person auf die Seite.", "Fragen?"][i]!,
    }));

  it("makes a Synthesia video with every slide as a background and the avatar small in front of it", async () => {
    const { owner, p, images } = await setup();
    await call(owner, "PUT", "/v1/admin/integrations/synthesia", { apiKey: "sy_good_key_123456" });
    const job = {
      kind: "slides",
      provider: "synthesia",
      title: "Erste Hilfe",
      language: "de",
      presentationId: p.id,
      avatarId: "anna_costume1_cameraA",
      slides: slidesOf(images),
      placement: { style: "circular", align: "left", scale: 0.35 },
      test: true,
    };
    // Only pictures the presentation has.
    const missing = await call(owner, "POST", "/v1/ai-video/jobs", {
      ...job,
      slides: [{ image: "AAAAAAAAAAAAAAAAAAAAAAAA.png", script: "x" }],
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error).toBe("missing_picture");

    const created = await call(owner, "POST", "/v1/ai-video/jobs", job);
    expect(created.statusCode).toBe(201);
    expect(created.json().job).toMatchObject({ kind: "slides", provider: "synthesia" });
    const uploadsBefore = seen.filter((r) => r.url === "/v2/assets").length;
    expect(await runJobs()).toBe(1);
    expect(seen.filter((r) => r.url === "/v2/assets").length - uploadsBefore).toBe(3);
    expect(seen.filter((r) => r.url === "/v2/assets").at(-1)!.headers["content-type"]).toBe("image/png");
    const sent = JSON.parse(seen.filter((r) => r.url === "/v2/videos" && r.method === "POST").at(-1)!.body);
    expect(sent).toMatchObject({
      title: "Erste Hilfe",
      test: true,
      aspectRatio: "16:9",
      callbackId: created.json().job.id,
    });
    expect(sent.input).toHaveLength(3);
    expect(sent.input[1]).toMatchObject({
      avatar: "anna_costume1_cameraA",
      scriptText: "Legen Sie die Person auf die Seite.",
      avatarSettings: { style: "circular", horizontalAlign: "left", scale: 0.35 },
    });
    expect(sent.input[1].background).toMatch(/^sa_\d+$/);
  });

  it("makes a HeyGen video with the avatar on the first and last slide and its voice in between", async () => {
    const { owner, p, images } = await setup();
    await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" });
    const job = {
      kind: "slides",
      provider: "heygen",
      title: "Erste Hilfe",
      language: "de",
      presentationId: p.id,
      avatarId: "look_1",
      slides: slidesOf(images),
      presence: "ends",
    };
    const voiceless = await call(owner, "POST", "/v1/ai-video/jobs", job);
    expect(voiceless.statusCode).toBe(400);
    expect(voiceless.json().error).toBe("voice_needed");

    expect((await call(owner, "POST", "/v1/ai-video/jobs", { ...job, voiceId: "voice_1" })).statusCode).toBe(201);
    expect(await runJobs()).toBe(1);
    const sent = JSON.parse(seen.filter((r) => r.url === "/v3/videos" && r.method === "POST").at(-1)!.body);
    expect(sent).toMatchObject({ type: "studio", aspect_ratio: "16:9", resolution: "1080p" });
    expect(sent.scenes.map((s: { type: string }) => s.type)).toEqual(["avatar_video", "image", "avatar_video"]);
    expect(sent.scenes[0].input).toMatchObject({
      avatar_id: "look_1",
      voice_id: "voice_1",
      script: "Wählen Sie die 112.",
      remove_background: true,
      background: { type: "image", source: { type: "asset_id" } },
    });
    expect(sent.scenes[1]).toMatchObject({
      type: "image",
      script: "Legen Sie die Person auf die Seite.",
      voice_id: "voice_1",
      source: { type: "asset_id" },
    });
  });

  it("writes the Video Agent's brief from the slides and hands over their pictures, a style and a brand kit", async () => {
    const { owner, p, images } = await setup();
    await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" });

    const brief = await call(owner, "POST", `/v1/presentations/${p.id}/video/prompt`, {
      language: "de",
      audience: "Lagerteam",
      callToAction: "Jetzt den Kurs abschließen",
    });
    expect(brief.statusCode).toBe(200);
    const prompt: string = brief.json().prompt;
    expect(prompt).toContain('training video titled "Erste Hilfe"');
    expect(prompt).toContain("Audience: Lagerteam.");
    expect(prompt).toContain("in German");
    expect(prompt).toContain("file 1 is slide 1");
    expect(prompt).toMatch(/Scene 1 \(0-\d+s\)/);
    expect(prompt).toContain('"Wählen Sie die 112."');
    // The presenter's script wins over the notes; slides without one fall back to the notes.
    expect(prompt).not.toContain("langsam sprechen");
    expect(prompt).toContain('"Fragen?"');
    expect(prompt).toContain("Jetzt den Kurs abschließen");
    expect(prompt.length).toBeLessThanOrEqual(10_000);
    const outline = (
      await call(owner, "POST", `/v1/presentations/${p.id}/video/prompt`, { useScripts: false, withSlides: false })
    ).json().prompt;
    expect(outline).toContain("Outline (write the narration yourself");
    expect(outline).toContain("Slide 2: Seitenlage - Kopf überstrecken.");

    expect((await call(owner, "GET", "/v1/ai-video/heygen/agent-styles")).json()).toEqual({
      styles: [{ id: "st_clean", name: "Clean corporate", imageUrl: expect.stringMatching(PROXIED) }],
    });

    const job = {
      kind: "agent",
      provider: "heygen",
      title: "Erste Hilfe (Agent)",
      language: "de",
      prompt,
      styleId: "st_clean",
      brandKitId: "bk_1",
      slideImages: { presentationId: p.id, images },
    };
    expect((await call(owner, "POST", "/v1/ai-video/jobs", job)).statusCode).toBe(201);
    expect(await runJobs()).toBe(1);
    const sent = JSON.parse(seen.filter((r) => r.url === "/v3/video-agents").at(-1)!.body);
    expect(sent).toMatchObject({ prompt, mode: "generate", style_id: "st_clean", brand_kit_id: "bk_1" });
    expect(sent.files).toHaveLength(3);
    expect(sent.files[0]).toMatchObject({ type: "asset_id" });
  });

  it("suggests texts for slides without one, from what is on them", async () => {
    const { owner, p } = await setup();
    const r = await call(owner, "POST", `/v1/presentations/${p.id}/video/scripts`, { slides: [1], language: "de" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ scripts: [{ slide: 1, script: "Kopf überstrecken." }] });
    expect((await call(owner, "POST", `/v1/presentations/${p.id}/video/scripts`, { slides: [7] })).statusCode).toBe(
      400,
    );
  });

  it("marks a video uploaded from a provider's own web app as AI-generated", async () => {
    const owner = await signup(ctx.app);
    const created = await call(owner, "POST", "/v1/videos", {
      filename: "erste-hilfe.mp4",
      contentType: "video/mp4",
      sizeBytes: 1000,
      aiProvider: "synthesia",
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().video.aiProvider).toBe("synthesia");
  });
});
