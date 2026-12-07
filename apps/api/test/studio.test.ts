import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import type { MediaPipeline } from "../src/media/pipeline.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { drain, fixtureVideo, generatedFixture, parkLeftoverJobs, pipelineFor } from "./media-helpers.js";

let ctx: TestContext;
let pipeline: MediaPipeline;

const fixture = generatedFixture;
const voice = () =>
  fixture("academy-fixture-voice-6s.m4a", ["-f", "lavfi", "-i", "sine=frequency=220:duration=6", "-c:a", "aac"]);
const smallClip = () =>
  fixture("academy-fixture-320x240-4s.mp4", [
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=320x240:rate=25:duration=4",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=660:duration=4",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-shortest",
  ]);

beforeAll(async () => {
  ctx = await createTestApp();
  pipeline = pipelineFor(ctx.services);
  await parkLeftoverJobs(ctx.services.sql);
  await Promise.all([fixtureVideo(), voice(), smallClip()]);
}, 120_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

/** Uploads a recording to the library (not attached to any course item). */
async function record(u: AuthResponse, body: Buffer, contentType: string, title: string) {
  const created = await call(u, "POST", "/v1/videos", {
    filename: `${title}.bin`,
    contentType,
    sizeBytes: body.length,
    title,
  });
  expect(created.statusCode).toBe(201);
  const { video, uploadUrl } = created.json();
  const put = await ctx.app.inject({
    method: "PUT",
    url: uploadUrl,
    headers: { ...bearer(u.token), "content-type": contentType },
    payload: body,
  });
  expect(put.statusCode).toBe(202);
  return video as { id: string };
}

const detail = async (u: AuthResponse, id: string) => (await call(u, "GET", `/v1/videos/${id}`)).json().video;

describe("studio", () => {
  it("processes a sound-only recording into an audio stream with a waveform", async () => {
    const owner = await signup(ctx.app);
    const v = await record(owner, await voice(), "audio/mp4", "Begrüßung");
    expect(await drain(pipeline)).toBe(1);

    const d = await detail(owner, v.id);
    expect(d).toMatchObject({
      status: "ready",
      kind: "audio",
      title: "Begrüßung",
      width: null,
      height: null,
      thumbnailUrl: null,
    });
    expect(d.durationMs).toBeGreaterThan(5_500);
    const master = await ctx.app.inject({ method: "GET", url: d.playbackUrl, headers: bearer(owner.token) });
    expect(master.body).toContain("audio/index.m3u8");
    const media = await ctx.app.inject({
      method: "GET",
      url: d.playbackUrl.replace("master.m3u8", "audio/index.m3u8"),
      headers: bearer(owner.token),
    });
    expect(media.statusCode).toBe(200);
    const waves = await ctx.app.inject({ method: "GET", url: d.waveformUrl, headers: bearer(owner.token) });
    expect(waves.headers["content-type"]).toBe("image/png");
    expect(waves.rawPayload.subarray(1, 4).toString("latin1")).toBe("PNG");
  }, 60_000);

  it("lists, renames and deletes library recordings, and keeps them from learners", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const v = await record(owner, await smallClip(), "video/mp4", "Demo");
    await drain(pipeline);

    const library = (await call(owner, "GET", "/v1/videos")).json().videos;
    expect(library).toEqual([
      expect.objectContaining({ id: v.id, title: "Demo", kind: "video", status: "ready", usedIn: null }),
    ]);
    expect((await call(learner, "GET", "/v1/videos")).statusCode).toBe(403);
    expect((await call(learner, "GET", `/v1/videos/${v.id}`)).statusCode).toBe(404);

    // The original file, for the video editor: trainers only, byte for byte.
    const source = await call(owner, "GET", `/v1/videos/${v.id}/source`);
    expect(source.statusCode).toBe(200);
    expect(source.headers["content-type"]).toBe("video/mp4");
    expect(source.headers["content-disposition"]).toContain('filename="Demo.bin"');
    expect(source.rawPayload.equals(await smallClip())).toBe(true);
    expect((await call(learner, "GET", `/v1/videos/${v.id}/source`)).statusCode).toBe(403);

    expect((await call(owner, "PATCH", `/v1/videos/${v.id}`, { title: "Demo, gekürzt" })).json().video.title).toBe(
      "Demo, gekürzt",
    );
    const deleted = await call(owner, "DELETE", `/v1/videos/${v.id}`);
    expect(deleted.statusCode).toBe(200);
    // A recording of its own has no copy at a provider (ADR 0315).
    expect(deleted.json()).toEqual({ atProviders: [] });
    expect((await call(owner, "GET", "/v1/videos")).json().videos).toEqual([]);
  }, 60_000);

  it("renders a cut joined from two recordings of different sizes", async () => {
    const owner = await signup(ctx.app);
    const a = await record(owner, await fixtureVideo(), "video/mp4", "Teil A");
    const b = await record(owner, await smallClip(), "video/mp4", "Teil B");
    const voiceOnly = await record(owner, await voice(), "audio/mp4", "Ton");
    await drain(pipeline);

    // Sound-only and video can't be joined; parts must lie within their recording.
    const mixed = await call(owner, "POST", `/v1/videos/${a.id}/render`, {
      title: "Gemischt",
      segments: [
        { assetId: a.id, startMs: 0, endMs: 1000 },
        { assetId: voiceOnly.id, startMs: 0, endMs: 1000 },
      ],
    });
    expect(mixed.statusCode).toBe(400);
    const tooLong = await call(owner, "POST", `/v1/videos/${a.id}/render`, {
      title: "Zu lang",
      segments: [{ assetId: b.id, startMs: 0, endMs: 60_000 }],
    });
    expect(tooLong.statusCode).toBe(400);

    const segments = [
      { assetId: a.id, startMs: 1000, endMs: 3000 },
      { assetId: a.id, startMs: 8000, endMs: 10_000 },
      { assetId: b.id, startMs: 0, endMs: 2000 },
    ];
    const res = await call(owner, "POST", `/v1/videos/${a.id}/render`, { title: "Zusammenschnitt", segments });
    expect(res.statusCode).toBe(202);
    const version = res.json().video;
    expect(version).toMatchObject({ status: "queued", derivedFrom: a.id, edits: segments, title: "Zusammenschnitt" });
    expect(await drain(pipeline)).toBe(1);

    const d = await detail(owner, version.id);
    expect(d).toMatchObject({ status: "ready", kind: "video", width: 640, height: 360 });
    expect(d.durationMs).toBeGreaterThan(5_700);
    expect(d.durationMs).toBeLessThan(6_400);
    // The originals are untouched.
    expect((await detail(owner, a.id)).durationMs).toBeGreaterThan(11_000);
  }, 120_000);

  it("puts a recording into a course, and copies one that is already used", async () => {
    const owner = await signup(ctx.app);
    const { course, module } = await draftCourse(ctx.app, owner.token);
    const v = await record(owner, await smallClip(), "video/mp4", "Händewaschen");
    await drain(pipeline);

    const first = await call(owner, "POST", `/v1/videos/${v.id}/insert`, {
      moduleId: module.id,
      title: "Richtig Hände waschen",
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().video.id).toBe(v.id);
    const lo = first.json().learningObject;
    expect(lo).toMatchObject({ type: "video", title: "Richtig Hände waschen", content: { videoAssetId: v.id } });
    expect(lo.durationSeconds).toBe(4);

    const used = (await call(owner, "GET", "/v1/videos")).json().videos.find((x: { id: string }) => x.id === v.id);
    expect(used.usedIn).toMatchObject({ learningObjectId: lo.id, courseId: course.id });
    expect((await call(owner, "DELETE", `/v1/videos/${v.id}`)).statusCode).toBe(409);

    // A second place gets its own copy, processed again.
    const second = await call(owner, "POST", `/v1/videos/${v.id}/insert`, {
      moduleId: module.id,
      title: "Wiederholung",
    });
    expect(second.statusCode).toBe(201);
    const copy = second.json().video;
    expect(copy.id).not.toBe(v.id);
    expect(second.json().learningObject.content.videoAssetId).toBe(copy.id);
    expect(await drain(pipeline)).toBe(1);
    expect(await detail(owner, copy.id)).toMatchObject({
      status: "ready",
      learningObjectId: second.json().learningObject.id,
    });
  }, 120_000);
});
