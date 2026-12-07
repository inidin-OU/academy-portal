/**
 * Editing recordings in the Studio: rendering a new version from parts of recordings, and putting a
 * recording into a course section. AI-made sources keep their mark (ADR 0317) in what is made from them.
 */
import type { FastifyInstance } from "fastify";
import { InsertVideoRequest, RenderVideoRequest } from "@academy/contracts";
import { withTenant, type Tx } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { appendEvent } from "../../../events/outbox.js";
import { assetPrefix, enqueueMediaJob } from "../../../media/pipeline.js";
import * as catalog from "../../catalog/repo.js";
import { IdParams, type AssetRow, type MediaContext } from "./context.js";

/** Rendering a new version from parts of one or more recordings, for people who may teach. */
export function registerRender(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, authoring, toAsset, loadAsset, withdrawnFrom } = ctx;

  /** Renders a new version from parts of one or more recordings; the originals stay as they are. */
  app.post("/v1/videos/:id/render", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RenderVideoRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    const video = await withTenant(sql, { tenantId }, async (tx) => {
      const base = await loadAsset(tx, id);
      if (!base) throw notFound("video");
      const ids = [...new Set(body.segments.map((s) => s.assetId))];
      if (await withdrawnFrom(tx, [id, ...ids], req.user)) throw notFound("video");
      const sources = await tx<AssetRow[]>`select * from video_assets where id in ${tx(ids)}`;
      for (const segment of body.segments) {
        const src = sources.find((x) => x.id === segment.assetId);
        if (!src) throw notFound("video");
        if (src.status !== "ready" || !src.sourceKey || src.durationMs === null) {
          throw new HttpError(409, "not_ready", "recordings can be edited once they are processed");
        }
        if (segment.endMs > src.durationMs + 500)
          throw new HttpError(400, "out_of_range", "a part ends after the end of its recording");
      }
      if (new Set(sources.map((x) => x.kind)).size > 1)
        throw new HttpError(400, "mixed_kinds", "video and sound-only recordings cannot be joined");
      const kind = sources[0]!.kind;
      const segments = body.segments.map((s) => ({
        ...s,
        endMs: Math.min(s.endMs, sources.find((x) => x.id === s.assetId)!.durationMs!),
      }));
      const [asset] = await tx<AssetRow[]>`
        insert into video_assets (tenant_id, original_filename, content_type, size_bytes, language, created_by, title, kind, derived_from, edits, status, ai_provider)
        values (${tenantId}, ${`${body.title}.${kind === "video" ? "mp4" : "mp3"}`}, ${kind === "video" ? "video/mp4" : "audio/mpeg"}, 1,
                ${base.language}, ${userId}, ${body.title}, ${kind}, ${base.derivedFrom ?? base.id}, ${tx.json(segments)}, 'queued',
                ${/* What is cut from an AI-made recording is AI-made (ADR 0317). */ sources.find((x) => x.aiProvider)?.aiProvider ?? null})
        returning *
      `;
      await enqueueMediaJob(tx, tenantId, asset!.id, "render");
      return asset!;
    });
    return reply.status(202).send({ video: toAsset(video) });
  });
}

/** Putting a recording into a course section, for people who may teach. */
export function registerInsert(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, store, authoring, toAsset, loadAsset, withdrawnFrom } = ctx;

  /**
   * Puts a recording into a course section as a new video item. A recording belongs to one item,
   * so one that is already in a course is copied (and processed again) for the new place.
   */
  app.post("/v1/videos/:id/insert", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(InsertVideoRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    const asset = await withTenant(sql, { tenantId }, async (tx) =>
      (await withdrawnFrom(tx, [id], req.user)) ? null : loadAsset(tx, id),
    );
    if (!asset) throw notFound("video");
    if (!asset.sourceKey || asset.status === "failed")
      throw new HttpError(409, "not_ready", "this recording has no usable file");
    const newItem = (tx: Tx, videoAssetId?: string) =>
      catalog.addLearningObject(tx, {
        tenantId,
        moduleId: body.moduleId,
        type: "video",
        title: body.title,
        durationSeconds: Math.round((asset.durationMs ?? 0) / 1000),
        skillTags: [],
        content: { checkpoints: [], ...(videoAssetId ? { videoAssetId } : {}) },
      });

    if (!asset.learningObjectId) {
      const result = await withTenant(sql, { tenantId }, async (tx) => {
        const courseId = await catalog.courseIdForModule(tx, body.moduleId);
        if (!courseId) throw notFound("module");
        const [locked] = await tx<AssetRow[]>`select * from video_assets where id = ${id} for update`;
        if (locked!.learningObjectId)
          throw new HttpError(409, "in_use", "this recording was just added somewhere else; try again");
        const lo = await newItem(tx, id);
        const [video] = await tx<
          AssetRow[]
        >`update video_assets set learning_object_id = ${lo.id}, updated_at = now() where id = ${id} returning *`;
        await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
        return { learningObject: lo, video: video! };
      });
      return reply.status(201).send({ learningObject: result.learningObject, video: toAsset(result.video) });
    }

    // Already in a course: a copy of the source file, processed again for the new item.
    const created = await withTenant(sql, { tenantId }, async (tx) => {
      const courseId = await catalog.courseIdForModule(tx, body.moduleId);
      if (!courseId) throw notFound("module");
      const lo = await newItem(tx);
      const [copy] = await tx<AssetRow[]>`
        insert into video_assets (tenant_id, learning_object_id, original_filename, content_type, size_bytes, language, created_by, title, kind, derived_from, edits, ai_provider)
        values (${tenantId}, ${lo.id}, ${asset.originalFilename}, ${asset.contentType}, ${asset.sizeBytes}, ${asset.language}, ${userId},
                ${asset.title}, ${asset.kind}, ${asset.derivedFrom}, ${asset.edits ? tx.json(asset.edits) : null}, ${asset.aiProvider})
        returning *
      `;
      const learningObject = await catalog.updateLearningObject(tx, lo.id, {
        content: { checkpoints: [], videoAssetId: copy!.id },
      });
      return { learningObject, copy: copy!, courseId };
    });
    const prefix = assetPrefix(tenantId, created.copy.id);
    const copyFile = async (from: string | null, to: string) => {
      const stream = from ? await store.get(from) : null;
      if (!stream) return null;
      await store.put(to, stream);
      return to;
    };
    const sourceKey = await copyFile(asset.sourceKey, `${prefix}/source`);
    const captionsKey = await copyFile(asset.captionsKey, `${prefix}/captions.txt`);
    const video = await withTenant(sql, { tenantId }, async (tx) => {
      const [copy] = await tx<AssetRow[]>`
        update video_assets set source_key = ${sourceKey}, captions_key = ${captionsKey}, status = 'queued', updated_at = now()
        where id = ${created.copy.id} returning *
      `;
      await enqueueMediaJob(tx, tenantId, created.copy.id);
      await appendEvent(tx, tenantId, "course.updated", { courseId: created.courseId }, `courses/${created.courseId}`);
      return copy!;
    });
    return reply.status(201).send({ learningObject: created.learningObject, video: toAsset(video) });
  });
}
