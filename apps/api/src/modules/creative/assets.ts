/** Creative asset routes: uploading a file to a draft or canvas, copying files between canvases, downloading. */
import { checkStoredUpload, declaredAi } from "../../media/uploads.js";
import type { ContentCredentialsConfig } from "../../media/provenance.js";
import { createHash, randomUUID } from "node:crypto";
import { Readable, Transform } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { CopyCreativeAssets } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
import { queueCreativeCleanup } from "./maintenance.js";
import { artifactDetail, checkArtifactRevision, loadArtifact, requireArtifactEditor } from "./artifact-access.js";

// Files of up to 50 MB (videos, large documents of art projects); a canvas holds up to 500 MB,
// other drafts 100 MB, a room 5 GB (ADR 0101).
const MAX_BYTES = 50 * 1024 * 1024;
const CANVAS_BYTES = 500 * 1024 ** 2,
  DRAFT_BYTES = 100 * 1024 ** 2,
  SPACE_BYTES = 5 * 1024 ** 3;
const Params = z.object({ id: z.uuid(), artifactId: z.uuid() });
const DownloadParams = Params.extend({ assetId: z.uuid() });
const UploadHeaders = z.object({
  "x-file-name": z.string().min(1).max(1500),
  "x-file-size": z.coerce.number().int().positive().max(MAX_BYTES),
  "x-file-type": z
    .enum(["image/png", "image/jpeg", "image/webp", "application/pdf", "application/octet-stream"])
    .default("application/octet-stream"),
  "x-creative-revision": z.coerce.number().int().positive(),
});
function mediaType(head: Buffer): string {
  if (head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (head[0] === 255 && head[1] === 216 && head[2] === 255) return "image/jpeg";
  if (head.subarray(0, 4).toString() === "RIFF" && head.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (head.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return "application/octet-stream";
}
/** What the asset route parts share: built once per registration in creativeAssetRoutes. */
type AssetRoutes = {
  app: FastifyInstance;
  sql: Sql;
  store: ObjectStore;
  config: ContentCredentialsConfig;
  auth: { onRequest: [FastifyInstance["authenticateAccount"]] };
};

/** Registers the asset routes with their raw-body parser; the parts below share the options built here. */
export async function creativeAssetRoutes(
  app: FastifyInstance,
  { sql, store, config }: { sql: Sql; store: ObjectStore; config: ContentCredentialsConfig },
) {
  app.addContentTypeParser("application/octet-stream", (_req: FastifyRequest, payload: Readable, done) =>
    done(null, payload),
  );
  const auth: AssetRoutes["auth"] = { onRequest: [app.authenticateAccount] };
  const ctx: AssetRoutes = { app, sql, store, config, auth };
  registerUploadRoute(ctx);
  registerCopyRoute(ctx);
  registerDownloadRoute(ctx);
}

/** Uploading one file: reserved first, streamed to storage, then published if the draft still allows it. */
function registerUploadRoute({ app, sql, store, config, auth }: AssetRoutes) {
  app.post(
    "/v1/creative/spaces/:id/artifacts/:artifactId/assets",
    { ...auth, bodyLimit: MAX_BYTES },
    async (req, reply) => {
      const { id, artifactId } = Params.parse(req.params);
      const headers = UploadHeaders.parse(req.headers);
      let filename: string;
      try {
        filename = decodeURIComponent(headers["x-file-name"]);
      } catch {
        throw new HttpError(400, "invalid_body", "invalid filename");
      }
      if (!filename.trim() || filename.length > 255 || /[\x00-\x1f\x7f/\\]/.test(filename))
        throw new HttpError(400, "invalid_body", "invalid filename");
      const reserved = headers["x-file-size"],
        mime = headers["x-file-type"];
      const actor = await creativeActor(sql, req.user);
      const assetId = randomUUID(),
        key = "creative/" + id + "/" + artifactId + "/" + assetId;
      await withCreative(sql, actor, async (tx) => {
        // Lock order is space then artifact for all reservations; quotas include private drafts.
        await requireCreativeMember(tx, id, false, true);
        await tx`select pg_advisory_xact_lock(hashtextextended(${id},124))`;
        const a = await loadArtifact(tx, id, artifactId, true);
        requireArtifactEditor(a);
        checkArtifactRevision(a, headers["x-creative-revision"]);
        const [quota] = await tx<{ spaceBytes: string; artifactBytes: string }[]>`
        select creative_storage_bytes(${id}) as space_bytes,
          coalesce((select sum(coalesce(bytes,reserved_bytes)) from creative_assets where artifact_id=${artifactId}),0)::text as artifact_bytes
      `;
        if (
          Number(quota!.spaceBytes) + reserved > SPACE_BYTES ||
          Number(quota!.artifactBytes) + reserved > (a.canvasRole ? CANVAS_BYTES : DRAFT_BYTES)
        )
          throw new HttpError(409, "creative_storage_limit", "space or draft storage limit reached");
        await tx`insert into creative_assets(id,artifact_id,uploaded_by,object_key,filename,mime,reserved_bytes)
        values(${assetId},${artifactId},creative_current_member_id(${id}),${key},${filename},${mime},${reserved})`;
      });
      const hash = createHash("sha256");
      let head = Buffer.alloc(0);
      const inspect = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          hash.update(chunk);
          if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
          done(null, chunk);
        },
      });
      const body = req.body as Readable;
      const timeout = setTimeout(() => body.destroy(new Error("creative upload timeout")), 600_000);
      timeout.unref();
      body.once("error", (err) => inspect.destroy(err));
      try {
        const { bytes } = await store.put(key, body.pipe(inspect), { maxBytes: reserved });
        if (bytes !== reserved)
          throw new HttpError(400, "creative_upload_size", "upload size differs from reservation");
        if (mime !== "application/octet-stream" && mime !== mediaType(head))
          throw new HttpError(400, "creative_upload_type", "file does not match its media type");
        // Made by a model? What the uploader says, and what the file itself carries (ADR 0317). A signed file is another file: its own size and hash.
        const checked = await checkStoredUpload({ config, store }, key, bytes, declaredAi(req.headers));
        const sha256 = checked.sha256 ?? hash.digest("hex");
        const result = await withCreative(sql, actor, async (tx) => {
          const a = await loadArtifact(tx, id, artifactId, true);
          requireArtifactEditor(a); // Revocation during streaming must prevent publication.
          const rows =
            await tx`update creative_assets set state='ready',bytes=${checked.bytes},sha256=${sha256},ai_generated=${checked.ai}
          where id=${assetId} and artifact_id=${artifactId} and state='pending' returning id`;
          if (!rows.length) throw notFound("creative upload");
          await tx`update creative_artifacts set updated_at=now() where id=${artifactId}`;
          const space = await requireCreativeMember(tx, id);
          await creativeEvent(tx, actor, space, "asset.created", assetId);
          return artifactDetail(tx, await loadArtifact(tx, id, artifactId));
        });
        return reply.code(201).header("Cache-Control", "private, no-store").send(result);
      } catch (err) {
        // Narrow compensation for this request's server-generated ID; no content read bypass.
        await sql`delete from creative_assets where id=${assetId} and object_key=${key} and state='pending'`;
        // The parent may already have cascaded and the first cleanup may have run
        // before put finished. Requeue after I/O has settled, even without the row.
        await queueCreativeCleanup(sql, key, reserved);
        if (err instanceof TooLargeError)
          throw new HttpError(413, "creative_upload_size", "upload exceeds reserved size");
        throw err;
      } finally {
        clearTimeout(timeout);
      }
    },
  );
}

/** Copying files of other canvases of the room into this one. */
function registerCopyRoute({ app, sql, store, auth }: AssetRoutes) {
  /**
   * Copies files of other canvases of the room into this one (ADR 0103), when parts of a canvas are
   * copied over: for whoever may read the source and draw here. A file of this canvas stays itself.
   * Answers old id → id here.
   */
  app.post(
    "/v1/creative/spaces/:id/artifacts/:artifactId/assets/copy",
    { ...auth, bodyLimit: 16 * 1024 },
    async (req) => {
      const { id, artifactId } = Params.parse(req.params);
      const body = parseBody(CopyCreativeAssets, req.body);
      const actor = await creativeActor(sql, req.user);
      type Source = {
        id: string;
        artifactId: string;
        objectKey: string;
        filename: string;
        mime: string;
        bytes: number;
        sha256: string;
      };
      const plan = await withCreative(sql, actor, async (tx) => {
        await requireCreativeMember(tx, id, false, true);
        await tx`select pg_advisory_xact_lock(hashtextextended(${id},124))`;
        const a = await loadArtifact(tx, id, artifactId, true);
        requireArtifactEditor(a);
        const ids = [...new Set(body.assetIds)];
        const sources = await tx<Source[]>`select f.id,f.artifact_id,f.object_key,f.filename,f.mime,f.bytes,f.sha256
        from creative_assets f join creative_artifacts src on src.id=f.artifact_id
        where f.id in ${tx(ids)} and f.state='ready' and src.space_id=${id} and creative_artifact_permission(src)`;
        if (sources.length !== ids.length) throw notFound("creative asset");
        const copies = sources
          .filter((f) => f.artifactId !== artifactId)
          .map((f) => ({ ...f, newId: randomUUID(), key: "" }));
        const total = copies.reduce((n, f) => n + f.bytes, 0);
        const [quota] = await tx<{ spaceBytes: string; artifactBytes: string }[]>`
        select creative_storage_bytes(${id}) as space_bytes,
          coalesce((select sum(coalesce(bytes,reserved_bytes)) from creative_assets where artifact_id=${artifactId}),0)::text as artifact_bytes
      `;
        if (
          Number(quota!.spaceBytes) + total > SPACE_BYTES ||
          Number(quota!.artifactBytes) + total > (a.canvasRole ? CANVAS_BYTES : DRAFT_BYTES)
        )
          throw new HttpError(409, "creative_storage_limit", "space or draft storage limit reached");
        for (const c of copies) {
          c.key = "creative/" + id + "/" + artifactId + "/" + c.newId;
          await tx`insert into creative_assets(id,artifact_id,uploaded_by,object_key,filename,mime,reserved_bytes)
          values(${c.newId},${artifactId},creative_current_member_id(${id}),${c.key},${c.filename},${c.mime},${c.bytes})`;
        }
        return { same: sources.filter((f) => f.artifactId === artifactId).map((f) => f.id), copies };
      });
      try {
        for (const c of plan.copies) {
          const stream = await store.get(c.objectKey);
          if (!stream) throw notFound("creative asset");
          const { bytes } = await store.put(c.key, stream, { maxBytes: c.bytes });
          if (bytes !== c.bytes) throw new HttpError(409, "creative_conflict", "a file changed while it was copied");
        }
        await withCreative(sql, actor, async (tx) => {
          // A copy is as AI-made as what it was copied from.
          for (const c of plan.copies)
            await tx`update creative_assets set state='ready',bytes=${c.bytes},sha256=${c.sha256},
          ai_generated=(select s.ai_generated from creative_assets s where s.id=${c.id})
          where id=${c.newId} and artifact_id=${artifactId} and state='pending'`;
          await tx`update creative_artifacts set updated_at=now() where id=${artifactId}`;
        });
      } catch (err) {
        for (const c of plan.copies) {
          await sql`delete from creative_assets where id=${c.newId} and object_key=${c.key} and state='pending'`;
          await queueCreativeCleanup(sql, c.key, c.bytes);
        }
        throw err;
      }
      return {
        copies: Object.fromEntries([
          ...plan.same.map((x) => [x, x]),
          ...plan.copies.map((c) => [c.id, c.newId]),
        ]) as Record<string, string>,
      };
    },
  );
}

/** Downloading one file of a draft or canvas. */
function registerDownloadRoute({ app, sql, store, auth }: AssetRoutes) {
  app.get("/v1/creative/spaces/:id/artifacts/:artifactId/assets/:assetId", auth, async (req, reply) => {
    const { id, artifactId, assetId } = DownloadParams.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    const asset = await withCreative(sql, actor, async (tx) => {
      await loadArtifact(tx, id, artifactId);
      const [row] = await tx<{ objectKey: string; filename: string; mime: string; bytes: number }[]>`
        select object_key,filename,mime,bytes from creative_assets where id=${assetId} and artifact_id=${artifactId} and state='ready'`;
      if (!row) throw notFound("creative asset");
      return row;
    });
    const stream = await store.get(asset.objectKey);
    if (!stream) throw notFound("creative asset");
    return reply
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'; sandbox")
      .header(
        "Content-Disposition",
        "attachment; filename=\"download\"; filename*=UTF-8''" + encodeURIComponent(asset.filename),
      )
      .header("Content-Length", asset.bytes)
      .type(asset.mime)
      .send(stream);
  });
}
