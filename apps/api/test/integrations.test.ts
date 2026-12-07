// The AI video integrations: connecting HeyGen and Synthesia, their avatar videos and translations, and their
// webhooks. One part of the integrations tests; the others are in the integrations-*.test.ts files.
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { AvatarJobRunner } from "../src/integrations/jobs.js";
import type { MediaPipeline } from "../src/media/pipeline.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { FIXTURE_VTT, drain, fixtureVideo, parkLeftoverJobs, pipelineFor, uploadVideo } from "./media-helpers.js";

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

const heygenWebhook = (tenantId: string, payload: object, secret = "hg_secret") => {
  const raw = JSON.stringify(payload);
  return ctx.app.inject({
    method: "POST",
    url: `/v1/integrations/heygen/webhook/${tenantId}`,
    headers: { "content-type": "application/json", signature: createHmac("sha256", secret).update(raw).digest("hex") },
    payload: raw,
  });
};

describe("AI video integrations", () => {
  it("connects a provider with a checked key, stores it hidden, and registers the webhook", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "GET", "/v1/admin/integrations")).statusCode).toBe(403);

    const bad = await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_wrong_key_000000" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe("integration_key_invalid");

    const good = await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" });
    expect(good.statusCode).toBe(200);
    expect(good.json().integration).toMatchObject({
      provider: "heygen",
      connected: true,
      accountName: "Erste-Hilfe GmbH",
      webhook: true,
      keyHint: "hg_goo…3456",
    });
    const listed = (await call(owner, "GET", "/v1/admin/integrations")).json().integrations;
    expect(JSON.stringify(listed)).not.toContain("hg_good_key_123456");
    expect(listed.find((i: { provider: string }) => i.provider === "synthesia")).toMatchObject({ connected: false });
    const hook = seen.find((r) => r.url === "/v3/webhooks/endpoints");
    expect(JSON.parse(hook!.body).url).toContain(`/v1/integrations/heygen/webhook/${owner.user.tenantId}`);

    expect((await call(owner, "DELETE", "/v1/admin/integrations/heygen")).json().integration.connected).toBe(false);
  });

  it("makes a HeyGen avatar video, woken by a signed webhook, and imports it with subtitles as AI-generated", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const job = {
      kind: "video",
      provider: "heygen",
      title: "Begrüßung",
      language: "en",
      scenes: [{ avatarId: "look_1", voiceId: "voice_1", script: "Welcome to first aid." }],
    };
    expect((await call(trainer, "POST", "/v1/ai-video/jobs", job)).statusCode).toBe(409);

    await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" });
    const created = await call(trainer, "POST", "/v1/ai-video/jobs", job);
    expect(created.statusCode).toBe(201);
    const id = created.json().job.id;
    expect(created.json().job).toMatchObject({ status: "queued", provider: "heygen", kind: "video" });

    // Handed over to HeyGen.
    expect(await runJobs()).toBe(1);
    const sent = JSON.parse(seen.filter((r) => r.url === "/v3/videos" && r.method === "POST").at(-1)!.body);
    expect(sent).toMatchObject({
      type: "avatar",
      avatar_id: "look_1",
      voice_id: "voice_1",
      script: "Welcome to first aid.",
      callback_id: id,
    });
    expect((await call(trainer, "GET", `/v1/ai-video/jobs/${id}`)).json().job.status).toBe("running");

    // Only signed webhooks are taken.
    expect(
      (
        await heygenWebhook(
          owner.user.tenantId,
          { event_type: "avatar_video.success", event_data: { video_id: "hv_1" } },
          "wrong",
        )
      ).statusCode,
    ).toBe(400);
    done.add("hv_1");
    expect(
      (
        await heygenWebhook(owner.user.tenantId, {
          event_type: "avatar_video.success",
          event_data: { video_id: "hv_1", callback_id: id },
        })
      ).statusCode,
    ).toBe(200);

    expect(await runJobs()).toBe(1);
    const finished = (await call(trainer, "GET", `/v1/ai-video/jobs/${id}`)).json().job;
    expect(finished).toMatchObject({ status: "done", error: null });
    expect(finished.videoAssetIds).toHaveLength(1);

    await drain(pipeline);
    const asset = (await call(trainer, "GET", `/v1/videos/${finished.videoAssetIds[0]}`)).json().video;
    expect(asset).toMatchObject({ status: "ready", title: "Begrüßung", aiProvider: "heygen", hasCaptions: true });
    expect(asset.transcript).toHaveLength(4);
  }, 120_000);

  it("translates a library video into two languages as two new videos", async () => {
    const owner = await signup(ctx.app);
    await call(owner, "PUT", "/v1/admin/integrations/heygen", { apiKey: "hg_good_key_123456" });
    const { module } = await draftCourse(ctx.app, owner.token);
    const { video: source } = await uploadVideo(ctx.app, owner.token, module.id);
    await drain(pipeline);

    const translate = {
      kind: "translation",
      provider: "heygen",
      title: "Netzwerke",
      videoAssetId: source.id,
      languages: ["German", "French"],
    };
    // The AI re-voices the person speaking: their consent first (ADR 0315).
    expect((await call(owner, "POST", "/v1/ai-video/jobs", translate)).json().error).toBe(
      "likeness_speaker_consent_missing",
    );
    const consent = await call(owner, "POST", "/v1/admin/likeness-consents", {
      subjectName: "Speaker of the recording",
      covers: "voice",
      scope: "Translations of this recording.",
      givenOn: "2026-11-01",
      confirmed: true,
      items: [{ provider: "library", kind: "voice", externalId: source.id }],
    });
    expect(consent.statusCode).toBe(201);
    const created = await call(owner, "POST", "/v1/ai-video/jobs", translate);
    expect(created.statusCode).toBe(201);
    await runJobs(); // uploads the video and starts the translation
    expect(seen.some((r) => r.url === "/v3/assets")).toBe(true);
    await ctx.services.sql`update avatar_jobs set run_after = now() where id = ${created.json().job.id}`;
    await runJobs(); // both languages finished: imported
    const job = (await call(owner, "GET", `/v1/ai-video/jobs/${created.json().job.id}`)).json().job;
    expect(job.status).toBe("done");
    expect(job.videoAssetIds).toHaveLength(2);
    const library = (await call(owner, "GET", "/v1/videos")).json().videos;
    expect(
      library
        .filter((v: { aiProvider: string | null }) => v.aiProvider === "heygen")
        .map((v: { title: string }) => v.title)
        .sort(),
    ).toEqual(["Netzwerke (French)", "Netzwerke (German)"]);
  }, 120_000);

  it("makes a Synthesia video from scenes, verified by its timestamped webhook signature", async () => {
    const owner = await signup(ctx.app);
    expect(
      (await call(owner, "PUT", "/v1/admin/integrations/synthesia", { apiKey: "sy_good_key_123456" })).json()
        .integration,
    ).toMatchObject({ connected: true, webhook: true });
    const created = await call(owner, "POST", "/v1/ai-video/jobs", {
      kind: "video",
      provider: "synthesia",
      title: "Notruf",
      test: true,
      scenes: [{ avatarId: "anna_costume1_cameraA", script: "Call 112.", background: "#ffffff" }],
    });
    const id = created.json().job.id;
    await runJobs();
    const sent = JSON.parse(seen.filter((r) => r.url === "/v2/videos" && r.method === "POST").at(-1)!.body);
    expect(sent).toMatchObject({
      test: true,
      callbackId: id,
      input: [{ avatar: "anna_costume1_cameraA", scriptText: "Call 112.", background: "#ffffff" }],
    });

    done.add("sv_1");
    const raw = JSON.stringify({ type: "video.completed", data: { id: "sv_1", callbackId: id } });
    const ts = String(Math.floor(Date.now() / 1000));
    const sign = (secret: string) => createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
    const send = (signature: string, timestamp = ts) =>
      ctx.app.inject({
        method: "POST",
        url: `/v1/integrations/synthesia/webhook/${owner.user.tenantId}`,
        headers: {
          "content-type": "application/json",
          "synthesia-timestamp": timestamp,
          "synthesia-signature": signature,
        },
        payload: raw,
      });
    expect((await send(sign("wrong"))).statusCode).toBe(400);
    expect((await send(sign("sy_secret"), "1000000000")).statusCode).toBe(400);
    expect((await send(sign("sy_secret"))).statusCode).toBe(200);

    await runJobs();
    const job = (await call(owner, "GET", `/v1/ai-video/jobs/${id}`)).json().job;
    expect(job.status).toBe("done");
    const library = (await call(owner, "GET", "/v1/videos")).json().videos;
    expect(library[0]).toMatchObject({ title: "Notruf", aiProvider: "synthesia" });
  }, 120_000);
});
