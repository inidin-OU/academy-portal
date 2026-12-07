// The presentation presenter: LiveAvatar presenting a canvas deck. One part of the integrations tests (see
// integrations.test.ts).
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AvatarJobRunner } from "../src/integrations/jobs.js";
import type { MediaPipeline } from "../src/media/pipeline.js";
import { approveLive, addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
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
// oxlint-disable-next-line eslint/no-unused-vars -- set in beforeAll; this part runs no jobs.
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

describe("presentation presenter", () => {
  const presenter = {
    provider: "liveavatar",
    avatarId: "la-avatar-1",
    avatarName: "Wayne",
    voiceId: null,
    language: "de",
    autoAdvance: true,
    questions: true,
    maxSessionMinutes: 5,
    dailyMinutes: 1,
  };
  const deck = {
    version: 1,
    background: "#ffffff",
    presenter,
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
        notes: "Nur für Trainer: Zeit im Blick behalten",
        script: "Wählen Sie die 112 und bleiben Sie ruhig.",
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
      { id: "av", type: "avatar", x: 1200, y: 500, w: 300, h: 300, rotation: 0, parent: "s1", shape: "circle" },
    ],
    path: ["s1"],
  };
  async function presented() {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const p = (await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Erste Hilfe", deck })).json()
      .presentation;
    const { course, module } = await draftCourse(ctx.app, owner.token);
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "presentation",
      title: "Folien",
      content: { presentationId: p.id },
    });
    return { owner, learner, p, course };
  }

  it("presents with the organisation's LiveAvatar, from the slides and never the notes", async () => {
    const { owner, p } = await presented();
    expect((await call(owner, "GET", `/v1/presentations/${p.id}/presenter`)).json()).toEqual({
      connected: false,
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
    });
    expect((await call(owner, "POST", `/v1/presentations/${p.id}/presenter/sessions`)).json().error).toBe(
      "not_connected",
    );
    await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" });
    // Closed until the organisation approved LiveAvatar for the presenter (ADR 0311).
    const block = {
      reason: "not_approved",
      mode: "presenter",
      provider: "liveavatar",
      owner: "organisation",
      recordIn: "portal",
    };
    expect((await call(owner, "GET", `/v1/presentations/${p.id}/presenter`)).json()).toEqual({
      connected: true,
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
      blocked: block,
    });
    expect((await call(owner, "POST", `/v1/presentations/${p.id}/presenter/sessions`)).json()).toMatchObject({
      error: "live_provider_not_approved",
      ...block,
    });
    // The live tutor's entry doesn't open the presenter: each mode has its own.
    await approveLive(ctx.app, owner, "liveavatar", "live_tutor");
    expect((await call(owner, "GET", `/v1/presentations/${p.id}/presenter`)).json().blocked).toEqual(block);
    await approveLive(ctx.app, owner, "liveavatar", "presenter");
    // Approved, and still closed here: no media server of our own in this installation (ADR 0335). No session token.
    expect((await call(owner, "GET", `/v1/presentations/${p.id}/presenter`)).json()).toEqual({
      connected: true,
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
      platformMissing: true,
    });
    const tokens = seen.filter((r) => r.url === "/v1/sessions/token").length;
    const pending = await call(owner, "POST", `/v1/presentations/${p.id}/presenter/sessions`);
    expect(pending.statusCode).toBe(409);
    expect(pending.json()).toMatchObject({ error: "live_media_unavailable" });
    expect(seen.filter((r) => r.url === "/v1/sessions/token").length).toBe(tokens);
    // What the presenter would know: the slides and their script, never the notes.
    const ctxOf = (await import("../src/modules/presentations/presenter.js")).presenterContext;
    const known = ctxOf("Erste Hilfe", deck as never, "de");
    expect(known.name).toBe("Academy: Erste Hilfe");
    expect(known.prompt).toContain("Wer, wo, was?");
    expect(known.prompt).toContain("Wählen Sie die 112");
    expect(known.prompt).not.toContain("Nur für Trainer");
    expect(known.opening_text).toContain("Erste Hilfe");
  });

  it("is open to learners only through a published course they may take", async () => {
    const { owner, learner, p, course } = await presented();
    await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" });
    await approveLive(ctx.app, owner, "liveavatar", "presenter");
    expect((await call(learner, "GET", `/v1/presentations/${p.id}/presenter`)).statusCode).toBe(404);
    expect((await call(learner, "POST", `/v1/presentations/${p.id}/presenter/sessions`)).statusCode).toBe(404);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    expect((await call(learner, "GET", `/v1/presentations/${p.id}/presenter`)).json()).toEqual({
      connected: true,
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
      platformMissing: true,
    });
    // Learners get the script and the presenter's place, never the notes.
    const seenByLearner = (await call(learner, "GET", `/v1/presentations/${p.id}`)).json().presentation.deck;
    expect(seenByLearner.items[0]).toMatchObject({ script: "Wählen Sie die 112 und bleiben Sie ruhig.", notes: "" });
    expect(seenByLearner.presenter).toMatchObject({ avatarId: "la-avatar-1" });
    expect((await call(learner, "POST", `/v1/presentations/${p.id}/presenter/sessions`)).json().error).toBe(
      "live_media_unavailable",
    );
    // A session that isn't the learner's own can't be ended by them.
    expect((await call(learner, "POST", `/v1/presenter-sessions/${randomUUID()}/end`)).json()).toMatchObject({
      ok: true,
      seconds: null,
    });
  });

  it("is off without a presenter in the deck, and a slide shows it at most once", async () => {
    const { owner, p } = await presented();
    await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" });
    const twice = { ...deck, items: [...deck.items, { ...deck.items[2]!, id: "av2" }] };
    expect((await call(owner, "PATCH", `/v1/presentations/${p.id}`, { deck: twice })).statusCode).toBe(400);
    const without = { ...deck, presenter: undefined };
    expect((await call(owner, "PATCH", `/v1/presentations/${p.id}`, { deck: without })).statusCode).toBe(200);
    expect((await call(owner, "GET", `/v1/presentations/${p.id}/presenter`)).json()).toMatchObject({
      connected: true,
      available: false,
    });
    expect((await call(owner, "POST", `/v1/presentations/${p.id}/presenter/sessions`)).statusCode).toBe(404);
  });
});
