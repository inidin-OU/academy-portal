import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { MediaPipeline } from "../src/media/pipeline.js";
import type { Services } from "../src/services.js";
import { bearer } from "./helpers.js";

/**
 * ffmpeg for making test clips from its built-in test sources (lavfi), which the guarded runner
 * refuses as input, as it should for uploads.
 */
export function generate(args: string[]): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile("ffmpeg", args, { maxBuffer: 16 << 20 }, (err) => (err ? reject(err) : resolve())),
  );
}

/**
 * A clip from ffmpeg's test sources, generated once per machine. It is written under a name of its own
 * and then renamed into place, so a file running at the same time in another worker or CI job never
 * reads it half written (ADR 0360).
 */
export async function generatedFixture(name: string, args: string[]): Promise<Buffer> {
  const path = join(tmpdir(), name);
  if (!existsSync(path)) {
    const ext = extname(name);
    const partial = `${path.slice(0, path.length - ext.length)}.${process.pid}-${Date.now()}${ext}`;
    await generate(["-hide_banner", "-y", ...args, partial]);
    await rename(partial, path);
  }
  return readFile(path);
}

/** A 12 s 640x360 clip with a tone. */
export function fixtureVideo(): Promise<Buffer> {
  return generatedFixture("academy-fixture-640x360-12s.mp4", [
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=640x360:rate=25:duration=12",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=12",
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
}

export const FIXTURE_VTT = `WEBVTT

00:00:00.500 --> 00:00:03.000
Welcome to Kubernetes networking fundamentals.

00:00:03.500 --> 00:00:06.000
Every pod gets its own IP address.

00:00:06.500 --> 00:00:09.000
Services give pods a stable virtual address.

00:00:09.500 --> 00:00:11.500
Ingress routes HTTP traffic from outside the cluster.
`;

export function pipelineFor(services: Services): MediaPipeline {
  return new MediaPipeline({
    sql: services.sql,
    store: services.store,
    transcriber: services.transcriber,
    log: { info: () => {}, error: () => {} },
    retryBaseMs: 0,
  });
}

/** Runs pipeline jobs until none are due. */
/**
 * Puts media and AI video jobs that earlier files in this worker left waiting out of reach, so a file
 * that counts the jobs it ran counts only its own (the files share their worker's database, ADR 0360).
 */
export async function parkLeftoverJobs(sql: Services["sql"]): Promise<void> {
  await sql`update media_jobs set run_after = 'infinity', locked_until = 'infinity' where status in ('queued', 'running')`;
  await sql`update avatar_jobs set run_after = 'infinity', locked_until = 'infinity' where status in ('queued', 'running', 'importing')`;
}

export async function drain(pipeline: MediaPipeline, max = 20): Promise<number> {
  let n = 0;
  while (n < max && (await pipeline.processNext())) n++;
  return n;
}

/** Creates a video learning object in a new module of `courseId` with an uploaded (not yet processed) video. */
export async function uploadVideo(
  app: FastifyInstance,
  token: string,
  moduleId: string,
  opts: { body?: Buffer; captions?: string; title?: string } = {},
) {
  const lo = (
    await app.inject({
      method: "POST",
      url: `/v1/modules/${moduleId}/learning-objects`,
      headers: bearer(token),
      payload: { type: "video", title: opts.title ?? "Networking basics", skillTags: ["k8s.networking"] },
    })
  ).json().learningObject;
  const body = opts.body ?? (await fixtureVideo());
  const created = await app.inject({
    method: "POST",
    url: "/v1/videos",
    headers: bearer(token),
    payload: {
      filename: "lecture.mp4",
      contentType: "video/mp4",
      sizeBytes: body.length,
      learningObjectId: lo.id,
      language: "en",
    },
  });
  if (created.statusCode !== 201) throw new Error(`create video failed: ${created.body}`);
  const { video, uploadUrl } = created.json();
  if (opts.captions) {
    const cap = await app.inject({
      method: "PUT",
      url: `/v1/videos/${video.id}/captions`,
      headers: { ...bearer(token), "content-type": "text/vtt" },
      payload: opts.captions,
    });
    if (cap.statusCode !== 200) throw new Error(`captions failed: ${cap.body}`);
  }
  const upload = await app.inject({
    method: "PUT",
    url: uploadUrl,
    headers: { ...bearer(token), "content-type": "video/mp4" },
    payload: body,
  });
  if (upload.statusCode !== 202) throw new Error(`upload failed: ${upload.statusCode} ${upload.body}`);
  return { lo, video: upload.json().video };
}
