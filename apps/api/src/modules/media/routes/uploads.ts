/**
 * Uploading a recording: announcing it, streaming its file to storage within the declared size, adding
 * captions and processing it again. The upload marks AI-made files (ADR 0317) before the job is queued.
 */
import type { FastifyInstance } from "fastify";
import type { Readable } from "node:stream";
import { CreateVideoRequest, VideoContent } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { appendEvent } from "../../../events/outbox.js";
import { TooLargeError } from "../../../storage/store.js";
import { checkStoredUpload } from "../../../media/uploads.js";
import { parseCaptions } from "../../../media/captions.js";
import { assetPrefix, enqueueMediaJob } from "../../../media/pipeline.js";
import * as catalog from "../../catalog/repo.js";
import { assertMediaFits } from "../../../billing/plans.js";
import { IdParams, type AssetRow, type MediaContext } from "./context.js";

const MAX_CAPTION_BYTES = 5 * 1024 * 1024;

/** Announcing a recording and sending its file, both for people who may teach. */
export function registerUploads(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, store, config, authoring, toAsset, loadAsset } = ctx;

  app.post("/v1/videos", authoring, async (req, reply) => {
    const body = parseBody(CreateVideoRequest, req.body);
    if (body.sizeBytes > config.maxUploadBytes) {
      throw new HttpError(413, "too_large", `videos may be at most ${config.maxUploadBytes} bytes`);
    }
    const { tid: tenantId, sub: userId } = req.user;
    // The plan's media storage (ADR 0098).
    await assertMediaFits(sql, tenantId, body.sizeBytes);
    const video = await withTenant(sql, { tenantId }, async (tx) => {
      let lo;
      if (body.learningObjectId) {
        lo = await catalog.getLearningObject(tx, body.learningObjectId);
        if (!lo) throw notFound("learning object");
        if (lo.type !== "video")
          throw new HttpError(400, "not_video", "videos can only be attached to video learning objects");
      }
      const [asset] = await tx<AssetRow[]>`
        insert into video_assets (tenant_id, learning_object_id, original_filename, content_type, size_bytes, language, created_by, title, kind, transcribe, ai_provider)
        values (${tenantId}, ${body.learningObjectId ?? null}, ${body.filename}, ${body.contentType}, ${body.sizeBytes},
                ${body.language}, ${userId}, ${body.title ?? null}, ${body.contentType.startsWith("audio/") ? "audio" : "video"}, ${body.transcribe}, ${body.aiProvider ?? null})
        returning *
      `;
      if (lo) {
        const content = VideoContent.parse(lo.content);
        await catalog.updateLearningObject(tx, lo.id, { content: { ...content, videoAssetId: asset!.id } });
      }
      return asset!;
    });
    return reply.status(201).send({ video: toAsset(video), uploadUrl: `/v1/videos/${video.id}/source` });
  });

  app.put("/v1/videos/:id/source", { ...authoring, bodyLimit: config.maxUploadBytes }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const asset = await withTenant(sql, { tenantId }, (tx) => loadAsset(tx, id));
    if (!asset) throw notFound("video");
    if (asset.status !== "uploading" && asset.status !== "failed") {
      throw new HttpError(409, "already_uploaded", "this video already has a source file; use reprocess instead");
    }
    if (!req.body || typeof (req.body as Readable).pipe !== "function") {
      throw new HttpError(415, "unsupported_media_type", "send the bytes with a video/* or audio/* content type");
    }
    const maxBytes = Math.min(Number(asset.sizeBytes), config.maxUploadBytes);
    // Reject a declared oversize body before reading any of it.
    if (Number(req.headers["content-length"] ?? 0) > maxBytes) {
      throw new HttpError(413, "too_large", "upload is larger than the declared size");
    }
    const key = `${assetPrefix(tenantId, id)}/source`;
    let bytes: number;
    try {
      // The declared size is the ceiling: a client cannot reserve a small upload and send a huge one.
      ({ bytes } = await store.put(key, req.body as Readable, { maxBytes }));
    } catch (err) {
      if (err instanceof TooLargeError)
        throw new HttpError(413, "too_large", "upload is larger than the declared size");
      throw err;
    }
    if (bytes === 0) throw new HttpError(400, "empty_upload", "the upload was empty");
    // Less than announced: the file was cut on the way. A stream made from it would stop after its
    // first seconds, so it is refused and may be sent again.
    if (bytes < Number(asset.sizeBytes)) {
      await store.deletePrefix(key);
      throw new HttpError(
        400,
        "upload_incomplete",
        `only ${bytes} of ${asset.sizeBytes} bytes arrived; upload the file again`,
      );
    }
    // Made by a model? What the uploader said, and what the file itself carries (ADR 0317): a file
    // with Content Credentials that say so is marked also where nobody said it.
    const checked = await checkStoredUpload({ config, store }, key, bytes, asset.aiProvider !== null);
    bytes = checked.bytes;
    const video = await withTenant(sql, { tenantId }, async (tx) => {
      const [updated] = await tx<AssetRow[]>`
        update video_assets set source_key = ${key}, size_bytes = ${bytes}, status = 'queued', error = null, updated_at = now(),
          ai_provider = coalesce(ai_provider, ${checked.ai ? "other" : null})
        where id = ${id} returning *
      `;
      await enqueueMediaJob(tx, tenantId, id);
      await appendEvent(
        tx,
        tenantId,
        "video.uploaded",
        { videoAssetId: id, learningObjectId: updated!.learningObjectId, sizeBytes: bytes },
        `videos/${id}`,
      );
      return updated!;
    });
    return reply.status(202).send({ video: toAsset(video) });
  });
}

/** Adding captions to a recording and processing it again, both for people who may teach. */
export function registerCaptionsAndReprocess(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, store, authoring, toAsset, loadAsset } = ctx;

  app.put("/v1/videos/:id/captions", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const asset = await withTenant(sql, { tenantId }, (tx) => loadAsset(tx, id));
    if (!asset) throw notFound("video");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req.body as Readable) {
      size += (chunk as Buffer).length;
      if (size > MAX_CAPTION_BYTES) throw new HttpError(413, "too_large", "caption files may be at most 5 MB");
      chunks.push(chunk as Buffer);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const cues = parseCaptions(raw);
    if (cues.length === 0) throw new HttpError(400, "invalid_captions", "no WebVTT or SRT cues found");
    const key = `${assetPrefix(tenantId, id)}/captions.txt`;
    await store.put(key, raw);
    const video = await withTenant(sql, { tenantId }, async (tx) => {
      const [updated] = await tx<
        AssetRow[]
      >`update video_assets set captions_key = ${key}, updated_at = now() where id = ${id} returning *`;
      // A video already past (or in) processing re-runs the transcript step; earlier ones pick captions
      // up on their own.
      if (updated!.status === "ready" || updated!.status === "processing")
        await enqueueMediaJob(tx, tenantId, id, "transcript");
      return updated!;
    });
    return { video: toAsset(video), cues: cues.length };
  });

  app.post("/v1/videos/:id/reprocess", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const video = await withTenant(sql, { tenantId }, async (tx) => {
      const asset = await loadAsset(tx, id);
      if (!asset) throw notFound("video");
      if (!asset.sourceKey) throw new HttpError(409, "no_source", "upload the video first");
      await enqueueMediaJob(tx, tenantId, id);
      return asset;
    });
    return reply.status(202).send({ video: toAsset(video) });
  });
}
