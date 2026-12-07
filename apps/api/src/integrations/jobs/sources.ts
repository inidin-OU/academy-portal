/** The files a job hands to its provider: slide pictures and library videos, read from the object store. */
import { JobFailed, readAll, type JobContext, type JobRow } from "./common.js";

/** A picture of a presentation (a slide taken in the browser), to hand to the provider. */
export async function slideImage(
  ctx: JobContext,
  job: JobRow,
  presentationId: string,
  image: string,
): Promise<{ bytes: Buffer; contentType: string }> {
  const stream = await ctx.store.get(`presentations/${job.tenantId}/${presentationId}/img/${image}`);
  if (!stream) throw new JobFailed("a picture of a slide is missing; start the video again from the presentation");
  return { bytes: await readAll(stream), contentType: image.endsWith(".png") ? "image/png" : "image/jpeg" };
}

/** The source file of a library video (to translate or dub it). */
export async function libraryVideo(
  ctx: JobContext,
  job: JobRow,
  videoAssetId: string,
): Promise<{ bytes: Buffer; contentType: string; durationMs: number | null }> {
  const [asset] = await ctx.tx(
    job,
    (tx) =>
      tx<{ sourceKey: string | null; contentType: string; durationMs: number | null }[]>`
        select source_key, content_type, duration_ms from video_assets where id = ${videoAssetId}
      `,
  );
  const stream = asset?.sourceKey ? await ctx.store.get(asset.sourceKey) : null;
  if (!asset || !stream) throw new JobFailed("the video to translate is no longer in the library");
  return { bytes: await readAll(stream), contentType: asset.contentType, durationMs: asset.durationMs };
}
