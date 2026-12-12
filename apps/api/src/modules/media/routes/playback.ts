/**
 * Playback through signed media links: the HLS files, thumbnail and waveform of a processed recording,
 * served only to signed-in people of its organisation who hold a valid media token.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { mayViewMedia } from "../../../media/viewer.js";
import { assetPrefix } from "../../../media/pipeline.js";
import { verifyMediaToken } from "../../../media/tokens.js";
import type { MediaContext } from "./context.js";

/** HLS, thumbnail and waveform files a media token may read, relative to the asset's prefix. */
const MEDIA_PATH =
  /^(hls\/master\.m3u8|hls\/([0-9]+p|audio)\/(index\.m3u8|init\.mp4|seg_\d{5}\.m4s)|thumb\.jpg|waves\.png)$/;
const MEDIA_TYPES: Record<string, string> = {
  m3u8: "application/vnd.apple.mpegurl",
  m4s: "video/iso.segment",
  mp4: "video/mp4",
  jpg: "image/jpeg",
  png: "image/png",
};

/** The media file route behind every playback, thumbnail and waveform URL. */
export function registerPlayback(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, store, config } = ctx;

  /**
   * Serves HLS playlists, segments and thumbnails to holders of a valid media token who are signed in
   * (ADR 0337: bearer or the media cookie).
   */
  app.get("/v1/media/:token/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { token, "*": path } = req.params as { token: string; "*": string };
    const claims = verifyMediaToken(config.keys.media, token);
    if (!claims) return reply.status(403).send({ error: "forbidden", message: "invalid or expired media token" });
    if (!(await mayViewMedia(sql, req.mediaViewer, claims, "media")))
      return reply.code(403).send({ error: "forbidden", message: "this link is for people of its organisation" });
    if (!MEDIA_PATH.test(path)) return reply.status(404).send({ error: "not_found", message: "not found" });
    // A recording in the trash (ADR 0325) plays no more, also from a link handed out before.
    const [trashed] = z.uuid().safeParse(claims.a).success
      ? await sql`select 1 from video_assets where id = ${claims.a} and trashed_at is not null`
      : [];
    if (trashed) return reply.status(404).send({ error: "not_found", message: "not found" });
    const stream = await store.get(`${assetPrefix(claims.t, claims.a)}/${path}`);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    const ext = path.slice(path.lastIndexOf(".") + 1);
    return reply
      .header("content-type", MEDIA_TYPES[ext] ?? "application/octet-stream")
      .header("cache-control", ext === "m3u8" ? "private, max-age=60" : "private, max-age=86400, immutable")
      .send(stream);
  });
}
