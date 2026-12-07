// The AI avatars in the Studio and the live tutor of a course. One part of the integrations tests (see
// integrations.test.ts).
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AvatarJobRunner } from "../src/integrations/jobs.js";
import type { MediaPipeline } from "../src/media/pipeline.js";
import { reindexCourse } from "../src/ai/knowledge.js";
import { withTenant } from "../src/db/client.js";
import { tutorContext } from "../src/integrations/tutor.js";
import { approveLive, addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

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

describe("AI avatars in the Studio", () => {
  it("lists the provider's avatars, voices and templates for trainers, normalised", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(trainer, "GET", "/v1/ai-video/heygen/avatars")).json().error).toBe("not_connected");
    await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" });

    expect((await call(trainer, "GET", "/v1/ai-video/providers")).json().providers).toEqual([
      { provider: "heygen", connected: true, webhook: true },
      { provider: "synthesia", connected: false, webhook: false },
    ]);
    expect((await call(learner, "GET", "/v1/ai-video/heygen/avatars")).statusCode).toBe(403);

    const avatars = (await call(trainer, "GET", "/v1/ai-video/heygen/avatars?ownership=public")).json();
    // The first page at once; "more" goes on in the whole list after it.
    expect(avatars.next).toBe("2");
    // Preview pictures and sounds through our API, never from the provider's host (ADR 0336).
    expect(avatars.items[0]).toEqual({
      id: "look_1",
      name: "Anna im Büro",
      imageUrl: expect.stringMatching(PROXIED),
      videoUrl: null,
      gender: "female",
      defaultVoiceId: "voice_1",
      own: false,
      tags: [],
    });
    expect(avatars.items[1]).toMatchObject({ id: "look_2", own: true });
    // Always asked for a side: the gallery the public one, the consent check (ADR 0288) the private one.
    expect(
      seen.filter((r) => r.url.startsWith("/v3/avatars/looks")).every((r) => /ownership=(public|private)/.test(r.url)),
    ).toBe(true);

    // Searching covers every avatar of the account, not just what the gallery loaded.
    const search = async (query: string) =>
      (await call(trainer, "GET", `/v1/ai-video/heygen/avatars?ownership=public&${query}`)).json();
    expect(await search("q=zoe")).toMatchObject({
      items: [{ id: "look_4", name: "Zoë am Whiteboard" }],
      next: null,
      total: 1,
    });
    expect((await search("q=classroom")).items.map((a: { id: string }) => a.id)).toEqual(["look_4"]);
    expect((await search("gender=female")).items.map((a: { id: string }) => a.id)).toEqual(["look_1", "look_4"]);
    expect((await search("gender=male&q=studio")).items.map((a: { id: string }) => a.id)).toEqual(["look_3"]);
    expect(await search("q=niemand")).toEqual({ items: [], next: null, total: 0 });
    expect((await search("token=2")).items.map((a: { id: string }) => a.id)).toEqual(["look_3", "look_4"]);
    expect((await search("gender=other")).error).toBe("validation_failed");

    const voices = (await call(trainer, "GET", "/v1/ai-video/heygen/voices?language=German")).json();
    expect(voices).toEqual({
      items: [
        {
          id: "voice_1",
          name: "Anna",
          language: "German",
          gender: "female",
          previewUrl: expect.stringMatching(PROXIED),
        },
      ],
      next: null,
    });

    expect((await call(trainer, "GET", "/v1/ai-video/heygen/templates")).json().items).toEqual([
      { id: "tpl_1", name: "Begrüßung", imageUrl: null },
    ]);
    expect((await call(trainer, "GET", "/v1/ai-video/heygen/templates/tpl_1")).json().template.variables).toEqual([
      { name: "first_name", type: "text", defaultValue: "Max" },
    ]);
  });

  it("offers Synthesia's stock avatars, since Synthesia has no list API", async () => {
    const owner = await signup(ctx.app);
    await call(owner, "PUT", "/v1/admin/integrations/synthesia", { apiKey: "sy_good_key_123456" });
    const avatars = (await call(owner, "GET", "/v1/ai-video/synthesia/avatars")).json();
    expect(avatars.items.map((a: { id: string }) => a.id)).toContain("anna_costume1_cameraA");
    expect((await call(owner, "GET", "/v1/ai-video/synthesia/brand-kits")).statusCode).toBe(404);
  });

  it("drafts a spoken script from a lesson with the Academy's AI", async () => {
    const owner = await signup(ctx.app);
    const { course, module } = await draftCourse(ctx.app, owner.token);
    const reading = (
      await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
        type: "reading",
        title: "Services explained",
        skillTags: ["k8s.services"],
        content: {
          body: "A Service gives a set of pods a stable virtual IP.\n\nNodePort exposes a port on every node.",
        },
      })
    ).json().learningObject;
    await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
    const res = await call(owner, "POST", "/v1/ai-video/script", {
      learningObjectId: reading.id,
      scenes: 2,
      language: "de",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().scenes).toHaveLength(2);
    expect(res.json().scenes[0].script).toContain("stable virtual IP");
    const [usage] = await ctx.services
      .sql`select count(*)::int as n from ai_usage where tenant_id = ${owner.user.tenantId} and feature = 'video_script'`;
    expect(usage!.n).toBe(1);
    expect((await call(owner, "POST", "/v1/ai-video/script", {})).statusCode).toBe(400);
  });
});

describe("live tutor", () => {
  async function tutorCourse() {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course, module } = await draftCourse(ctx.app, owner.token);
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "reading",
      title: "Recovery position",
      skillTags: ["first-aid.recovery"],
      content: { body: "Turn the person on their side and tilt the head back to keep the airway open." },
    });
    await reindexCourse(ctx.services.sql, owner.user.tenantId, course.id);
    return { owner, learner, course };
  }
  const settings = { enabled: true, avatarId: "la-avatar-1", language: "de", maxSessionMinutes: 5, dailyMinutes: 20 };

  it("is set up per course; the course material stays with us (LITE mode, ADR 0335)", async () => {
    const { owner, learner, course } = await tutorCourse();
    expect((await call(owner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, settings)).json().error).toBe(
      "not_connected",
    );
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_bad_key_000000" })).json().error,
    ).toBe("integration_key_invalid");
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" })).json()
        .integration,
    ).toMatchObject({ connected: true, webhook: false });

    const avatars = (await call(owner, "GET", "/v1/live-tutor/avatars")).json();
    expect(avatars.items).toEqual([
      {
        id: "la-avatar-1",
        name: "Wayne",
        imageUrl: expect.stringMatching(PROXIED),
        videoUrl: null,
        gender: null,
        defaultVoiceId: "la-voice-1",
        own: false,
      },
    ]);
    expect((await call(learner, "GET", "/v1/live-tutor/avatars")).statusCode).toBe(403);
    expect((await call(learner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, settings)).statusCode).toBe(403);

    const contexts = seen.filter((r) => r.url.startsWith("/v1/contexts")).length;
    const saved = await call(owner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, settings);
    expect(saved.statusCode).toBe(200);
    expect(saved.json().tutor).toMatchObject({
      connected: true,
      // No media server or relay node in this installation: the settings say the platform hasn't set it up.
      platformMissing: true,
      enabled: true,
      avatarId: "la-avatar-1",
      language: "de",
      contextReady: true,
      contextError: null,
    });
    // LiveAvatar gets no context: the material goes into the instructions of the tutor's voice, per session.
    expect(seen.filter((r) => r.url.startsWith("/v1/contexts")).length).toBe(contexts);
    const context = (await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) =>
      tutorContext(tx, course.id, "de"),
    ))!;
    expect(context.name).toBe("Academy: Kubernetes Networking");
    expect(context.prompt).toContain("Turn the person on their side");
    expect(context.prompt).toContain('code "de"');
    expect(context.opening_text).toContain("Kubernetes Networking");
    // The tutor's first words say that an AI speaks (ADR 0321).
    expect(context.opening_text).toContain("KI-Tutor, kein Mensch");
    expect(context.prompt).toContain("You are an AI tutor");
  });

  it("stays closed for learners until it is approved, and without our media server", async () => {
    const { owner, learner, course } = await tutorCourse();
    await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" });
    await call(owner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, { ...settings, dailyMinutes: 1 });

    // A draft course is not open to learners.
    expect((await call(learner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {})).statusCode).toBe(403);
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    // Closed until the organisation approved LiveAvatar for the live tutor (ADR 0311); the learner is pointed nowhere.
    const block = { reason: "not_approved", mode: "live_tutor", provider: "liveavatar", owner: "organisation" };
    expect((await call(learner, "GET", `/v1/courses/${course.id}/live-tutor`)).json()).toEqual({
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
      blocked: { ...block, recordIn: null },
    });
    expect((await call(owner, "GET", `/v1/courses/${course.id}/live-tutor`)).json().blocked).toEqual({
      ...block,
      recordIn: "portal",
    });
    const tokens = seen.filter((r) => r.url === "/v1/sessions/token").length;
    expect((await call(learner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {})).json()).toMatchObject({
      error: "live_provider_not_approved",
      ...block,
    });
    expect(seen.filter((r) => r.url === "/v1/sessions/token").length).toBe(tokens);
    await approveLive(ctx.app, owner, "liveavatar", "live_tutor");

    // Approved, and still closed here: this installation has no media server of its own, and the
    // browser joins only ours (ADR 0335). No session token is minted (the whole path: live-avatar-relay.test.ts).
    expect((await call(learner, "GET", `/v1/courses/${course.id}/live-tutor`)).json()).toEqual({
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
      platformMissing: true,
    });
    const pending = await call(learner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, { pushToTalk: true });
    expect(pending.statusCode).toBe(409);
    expect(pending.json()).toMatchObject({ error: "live_media_unavailable" });
    expect(seen.filter((r) => r.url === "/v1/sessions/token").length).toBe(tokens);
    expect((await ctx.services.sql`select 1 from live_tutor_sessions where course_id = ${course.id}`).length).toBe(0);
  });

  it("is off for learners when the course has none or LiveAvatar is disconnected", async () => {
    const { owner, learner, course } = await tutorCourse();
    await call(owner, "POST", `/v1/courses/${course.id}/publish`);
    expect((await call(learner, "GET", `/v1/courses/${course.id}/live-tutor`)).json()).toEqual({
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
    });
    await call(owner, "PUT", "/v1/admin/integrations/liveavatar", { apiKey: "la_good_key_123456" });
    await call(owner, "PUT", `/v1/courses/${course.id}/live-tutor/settings`, settings);
    await approveLive(ctx.app, owner, "liveavatar", "live_tutor");
    expect((await call(learner, "GET", `/v1/courses/${course.id}/live-tutor`)).json()).toEqual({
      available: false,
      remainingSeconds: 0,
      maxSessionSeconds: 0,
      platformMissing: true,
    });
    await call(owner, "DELETE", "/v1/admin/integrations/liveavatar");
    expect((await call(learner, "GET", `/v1/courses/${course.id}/live-tutor`)).json().available).toBe(false);
    expect((await call(learner, "POST", `/v1/courses/${course.id}/live-tutor/sessions`, {})).statusCode).toBe(409);
  });
});
