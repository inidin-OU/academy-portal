/**
 * Reading one recording: its original file for the video editor, and its details with chapters,
 * transcript and caption tracks. Withdrawn recordings and, for learners, unpublished ones stay hidden.
 */
import type { FastifyInstance } from "fastify";
import type { CaptionTrack, Chapter, TranscriptSegment, VideoDetail } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { can } from "../../../auth/plugin.js";
import { IdParams, type MediaContext } from "./context.js";

/** A recording's source file (people who may teach) and its details (everyone signed in who may see it). */
export function registerVideoReads(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, store, authed, authoring, toAsset, loadAsset, withdrawnFrom, visibleToLearner } = ctx;

  /** The original file, for editing it further (Studio → Edit opens it in the video editor). */
  app.get("/v1/videos/:id/source", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const asset = await withTenant(sql, { tenantId: req.user.tid }, async (tx) =>
      (await withdrawnFrom(tx, [id], req.user)) ? null : loadAsset(tx, id),
    );
    if (!asset) throw notFound("video");
    if (!asset.sourceKey) throw new HttpError(409, "no_source", "this video has no source file yet");
    const [body, size] = await Promise.all([store.get(asset.sourceKey), store.size(asset.sourceKey)]);
    if (!body) throw notFound("video file");
    const name = asset.originalFilename.replace(/[^\w.\- ]+/g, "_") || "video";
    reply
      .header("content-type", asset.contentType || "application/octet-stream")
      .header("content-disposition", `attachment; filename="${name}"`)
      .header("cache-control", "private, no-store");
    if (size !== null) reply.header("content-length", String(size));
    return reply.send(body);
  });

  app.get("/v1/videos/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const detail = await withTenant(sql, { tenantId: req.user.tid }, async (tx): Promise<VideoDetail | null> => {
      const asset = await loadAsset(tx, id);
      if (!asset) return null;
      if (await withdrawnFrom(tx, [id], req.user)) return null;
      if (!can(req.user, "teach") && (asset.status !== "ready" || !(await visibleToLearner(tx, asset, req.user.sub))))
        return null;
      const chapters = await tx<Chapter[]>`
        select position, start_ms, end_ms, title from chapters where video_asset_id = ${id} order by position
      `;
      const transcript = await tx<TranscriptSegment[]>`
        select start_ms, end_ms, text from transcript_segments where video_asset_id = ${id} order by seq
      `;
      const captionTracks = await tx<CaptionTrack[]>`
        select language, segments from video_caption_tracks where video_asset_id = ${id} order by language
      `;
      return {
        ...toAsset(asset),
        chapters: [...chapters],
        transcript: [...transcript],
        captionTracks: [...captionTracks],
      };
    });
    if (!detail) throw notFound("video");
    return { video: detail };
  });
}
