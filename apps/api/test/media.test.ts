import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HIGHLIGHT_END, HIGHLIGHT_START } from "@academy/contracts";
import { run } from "../src/media/ffmpeg.js";
import type { MediaPipeline } from "../src/media/pipeline.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { FIXTURE_VTT, drain, fixtureVideo, pipelineFor, uploadVideo } from "./media-helpers.js";

let ctx: TestContext;
let pipeline: MediaPipeline;

beforeAll(async () => {
  ctx = await createTestApp();
  pipeline = pipelineFor(ctx.services);
  await fixtureVideo();
}, 60_000);
afterAll(() => ctx.close());

describe("video pipeline", () => {
  it("turns an upload with captions into an adaptive stream with transcript and chapters", async () => {
    const owner = await signup(ctx.app);
    const { course, module } = await draftCourse(ctx.app, owner.token);
    const { lo, video } = await uploadVideo(ctx.app, owner.token, module.id, { captions: FIXTURE_VTT });
    expect(video).toMatchObject({ status: "queued", hasCaptions: true, playbackUrl: null });

    await drain(pipeline);

    const detail = (
      await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(owner.token) })
    ).json().video;
    expect(detail).toMatchObject({ status: "ready", width: 640, height: 360, error: null });
    expect(detail.durationMs).toBeGreaterThan(11_000);
    expect(detail.transcript).toHaveLength(4);
    expect(detail.transcript[1]).toEqual({ startMs: 3500, endMs: 6000, text: "Every pod gets its own IP address." });
    expect(detail.chapters).toEqual([
      { position: 1, startMs: 0, endMs: detail.durationMs, title: "Welcome to Kubernetes networking fundamentals" },
    ]);

    // Master playlist → rendition playlist → init segment and media segments, all through the signed URL.
    expect((await ctx.app.inject({ method: "GET", url: detail.playbackUrl })).statusCode).toBe(401); // signed in only (ADR 0337)
    const master = await ctx.app.inject({ method: "GET", url: detail.playbackUrl, headers: bearer(owner.token) });
    expect(master.statusCode).toBe(200);
    expect(master.headers["content-type"]).toBe("application/vnd.apple.mpegurl");
    expect(master.body).toContain("360p/index.m3u8");
    expect(master.body).not.toContain("720p");
    const base = detail.playbackUrl.replace("master.m3u8", "");
    const media = await ctx.app.inject({ method: "GET", url: `${base}360p/index.m3u8`, headers: bearer(owner.token) });
    expect(media.body).toContain('#EXT-X-MAP:URI="init.mp4"');
    const segments = media.body.split("\n").filter((l: string) => l.endsWith(".m4s"));
    expect(segments.length).toBeGreaterThanOrEqual(3);
    for (const file of ["init.mp4", segments[0]]) {
      const res = await ctx.app.inject({ method: "GET", url: `${base}360p/${file}`, headers: bearer(owner.token) });
      expect(res.statusCode).toBe(200);
      expect(res.rawPayload.length).toBeGreaterThan(100);
    }
    const thumb = await ctx.app.inject({ method: "GET", url: detail.thumbnailUrl, headers: bearer(owner.token) });
    expect(thumb.headers["content-type"]).toBe("image/jpeg");
    expect(thumb.rawPayload.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

    // The learning object picked up the duration and the asset link.
    const editor = (
      await ctx.app.inject({ method: "GET", url: `/v1/courses/${course.id}`, headers: bearer(owner.token) })
    ).json().course;
    const updated = editor.modules
      .flatMap((m: { learningObjects: unknown[] }) => m.learningObjects)
      .find((l: { id: string }) => l.id === lo.id);
    expect(updated).toMatchObject({ durationSeconds: 12, content: { videoAssetId: video.id } });

    const events = await ctx.services.sql<{ type: string }[]>`
      select type from outbox where tenant_id = ${owner.user.tenantId} and type like 'video.%' order by seq
    `;
    expect(events.map((e) => e.type)).toEqual(["video.uploaded", "video.ready"]);
  }, 60_000);

  it("searches transcripts with stemming and only within courses the caller may see", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course, module } = await draftCourse(ctx.app, owner.token, "Cluster Networking");
    const { video, lo } = await uploadVideo(ctx.app, owner.token, module.id, {
      captions: FIXTURE_VTT,
      title: "Pods and services",
    });
    await drain(pipeline);

    const search = (token: string, q: string) =>
      ctx.app
        .inject({ method: "GET", url: `/v1/search?q=${encodeURIComponent(q)}`, headers: bearer(token) })
        .then((r) => r.json().hits);

    // Draft course: authors find it, learners do not.
    expect(await search(owner.token, "stable address")).toHaveLength(1);
    expect(await search(learner.token, "stable address")).toEqual([]);

    await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });
    const [hit] = await search(learner.token, "routing");
    expect(hit).toMatchObject({
      videoAssetId: video.id,
      learningObjectId: lo.id,
      learningObjectTitle: "Pods and services",
      courseId: course.id,
      courseTitle: "Cluster Networking",
      startMs: 9500,
      endMs: 11500,
    });
    // "routing" matched "routes" via English stemming, and is marked for highlighting.
    expect(hit.snippet).toContain(`${HIGHLIGHT_START}routes${HIGHLIGHT_END}`);
    expect(await search(learner.token, "nonexistentword")).toEqual([]);
  }, 60_000);

  it("re-runs only the transcript step when captions arrive after processing", async () => {
    const owner = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    const { video } = await uploadVideo(ctx.app, owner.token, module.id);
    await drain(pipeline);
    let detail = (
      await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(owner.token) })
    ).json().video;
    expect(detail).toMatchObject({ status: "ready", transcript: [], chapters: [] });

    const res = await ctx.app.inject({
      method: "PUT",
      url: `/v1/videos/${video.id}/captions`,
      headers: { ...bearer(owner.token), "content-type": "text/vtt" },
      payload: FIXTURE_VTT,
    });
    expect(res.json().cues).toBe(4);
    await drain(pipeline);
    detail = (
      await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(owner.token) })
    ).json().video;
    expect(detail.status).toBe("ready");
    expect(detail.transcript).toHaveLength(4);

    const [job] = await ctx.services.sql<{ completedSteps: string[] }[]>`
      select completed_steps from media_jobs where video_asset_id = ${video.id} order by created_at desc limit 1
    `;
    expect(job!.completedSteps).toEqual(["transcript", "finalize"]);
  }, 60_000);

  it("fails a file that holds less picture than it announces, saying so, instead of a stream that stops early", async () => {
    const owner = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    // A download cut short: its header (in front) still promises 12 s.
    const whole = join(tmpdir(), `academy-fixture-faststart-${process.pid}.mp4`);
    await run("ffmpeg", [
      "-hide_banner",
      "-y",
      "-i",
      join(tmpdir(), "academy-fixture-640x360-12s.mp4"),
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      whole,
    ]);
    const bytes = await readFile(whole);
    await rm(whole, { force: true });
    const { video } = await uploadVideo(ctx.app, owner.token, module.id, {
      body: bytes.subarray(0, Math.round(bytes.length / 5)),
    });
    await drain(pipeline);
    const detail = (
      await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(owner.token) })
    ).json().video;
    expect(detail.status).toBe("failed");
    expect(detail.error).toMatch(/incomplete or damaged/);
  }, 60_000);

  it("retries a broken upload, then marks it failed with the reason", async () => {
    const owner = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    const { video } = await uploadVideo(ctx.app, owner.token, module.id, {
      body: Buffer.from("definitely not a video"),
    });

    await drain(pipeline);
    const detail = (
      await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(owner.token) })
    ).json().video;
    expect(detail.status).toBe("failed");
    expect(detail.error).toMatch(/ffprobe/);
    const [job] = await ctx.services.sql<{ status: string; attempts: number }[]>`
      select status, attempts from media_jobs where video_asset_id = ${video.id}
    `;
    expect(job).toEqual({ status: "failed", attempts: 3 });
    const [event] = await ctx.services.sql<{ type: string }[]>`
      select type from outbox where tenant_id = ${owner.user.tenantId} and type = 'video.failed'
    `;
    expect(event).toBeDefined();
  }, 60_000);

  it("resumes a job whose worker died once its lease expires", async () => {
    const owner = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    const { video } = await uploadVideo(ctx.app, owner.token, module.id);
    // Simulate a worker that claimed the job, finished probing, then crashed.
    await ctx.services.sql`
      update media_jobs set status = 'running', attempts = 1, completed_steps = '{probe}', locked_until = now() + interval '1 hour'
      where video_asset_id = ${video.id}
    `;
    // Other test files share the database, so drain() may run their jobs: the check is on this one.
    await drain(pipeline);
    const [held] = await ctx.services.sql<{ status: string; attempts: number; completedSteps: string[] }[]>`
      select status, attempts, completed_steps from media_jobs where video_asset_id = ${video.id}
    `;
    expect(held).toEqual({ status: "running", attempts: 1, completedSteps: ["probe"] });
    await ctx.services
      .sql`update media_jobs set locked_until = now() - interval '1 second' where video_asset_id = ${video.id}`;
    await drain(pipeline);
    const [job] = await ctx.services.sql<{ status: string; completedSteps: string[] }[]>`
      select status, completed_steps from media_jobs where video_asset_id = ${video.id}
    `;
    expect(job).toEqual({
      status: "done",
      completedSteps: ["probe", "transcode", "thumbnail", "waveform", "transcript", "finalize"],
    });
  }, 60_000);
});

describe("video access control", () => {
  it("rejects oversize, mistyped and unauthorised uploads", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const create = (token: string, payload: object) =>
      ctx.app.inject({ method: "POST", url: "/v1/videos", headers: bearer(token), payload });
    const ok = { filename: "a.mp4", contentType: "video/mp4", sizeBytes: 10 };

    expect((await create(learner.token, ok)).statusCode).toBe(403);
    expect((await create(owner.token, { ...ok, contentType: "application/pdf" })).statusCode).toBe(400);
    expect((await create(owner.token, { ...ok, sizeBytes: 10 * 1024 ** 4 })).statusCode).toBe(413);

    const { video, uploadUrl } = (await create(owner.token, ok)).json();
    const tooBig = await ctx.app.inject({
      method: "PUT",
      url: uploadUrl,
      headers: { ...bearer(owner.token), "content-type": "video/mp4" },
      payload: Buffer.alloc(11),
    });
    expect(tooBig.statusCode).toBe(413);
    // Same, streamed without a Content-Length: detected while writing, still answered with 413.
    const tooBigChunked = await ctx.app.inject({
      method: "PUT",
      url: uploadUrl,
      headers: { ...bearer(owner.token), "content-type": "video/mp4" },
      payload: Readable.from([Buffer.alloc(6), Buffer.alloc(6)]),
    });
    expect(tooBigChunked.statusCode).toBe(413);
    const wrongType = await ctx.app.inject({
      method: "PUT",
      url: uploadUrl,
      headers: { ...bearer(owner.token), "content-type": "application/json" },
      payload: { not: "video" },
    });
    expect(wrongType.statusCode).toBe(415);
    // Fewer bytes than announced: cut on the way, refused, may be sent again.
    const cut = await ctx.app.inject({
      method: "PUT",
      url: uploadUrl,
      headers: { ...bearer(owner.token), "content-type": "video/mp4" },
      payload: Buffer.alloc(4),
    });
    expect(cut.statusCode).toBe(400);
    expect(cut.json().error).toBe("upload_incomplete");
    const detail = (
      await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(owner.token) })
    ).json().video;
    expect(detail.status).toBe("uploading");
  });

  it("hides videos of draft courses from learners and guards media URLs", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const other = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    const { video } = await uploadVideo(ctx.app, owner.token, module.id);
    await drain(pipeline);

    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(other.token) })).statusCode,
    ).toBe(404);

    const { playbackUrl } = (
      await ctx.app.inject({ method: "GET", url: `/v1/videos/${video.id}`, headers: bearer(owner.token) })
    ).json().video;
    const token = playbackUrl.split("/")[3];
    const tampered = token.slice(0, -2) + (token.endsWith("A") ? "BB" : "AA");
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/media/${tampered}/hls/master.m3u8`,
          headers: bearer(owner.token),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/media/${token}/source`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/media/${token}/hls/../source`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/media/${token}/captions.txt`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(404);
  }, 60_000);
});
