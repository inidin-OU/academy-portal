import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repairStreamsWithoutInit, type MediaPipeline } from "../src/media/pipeline.js";
import { createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { drain, pipelineFor, uploadVideo } from "./media-helpers.js";

let ctx: TestContext;
let pipeline: MediaPipeline;
beforeAll(async () => {
  ctx = await createTestApp();
  pipeline = pipelineFor(ctx.services);
}, 60_000);
afterAll(() => ctx.close());

const quiet = { info: () => {} };

describe("HLS streams", () => {
  it("have an init segment in every rendition, and are made again when one is missing", async () => {
    const owner = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    const { video } = await uploadVideo(ctx.app, owner.token, module.id);
    await drain(pipeline);
    const [asset] = await ctx.services.sql<
      { hlsKey: string }[]
    >`select hls_key from video_assets where id = ${video.id}`;
    const dir = asset!.hlsKey.slice(0, asset!.hlsKey.lastIndexOf("/"));
    expect(await ctx.services.store.size(`${dir}/360p/init.mp4`)).toBeGreaterThan(0);

    // A stream made before the fix: the init segment is missing.
    await rm(join(ctx.config.storageDir, `${dir}/360p/init.mp4`));
    expect(await repairStreamsWithoutInit(ctx.services.sql, ctx.services.store, quiet)).toBeGreaterThanOrEqual(1);
    await drain(pipeline);
    expect(await ctx.services.store.size(`${dir}/360p/init.mp4`)).toBeGreaterThan(0);
    expect(await repairStreamsWithoutInit(ctx.services.sql, ctx.services.store, quiet)).toBe(0);
  }, 180_000);
});
