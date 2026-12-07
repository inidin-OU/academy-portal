/** Pictures and attachments of posts. */
import { checkStoredUpload, declaredAi } from "../../media/uploads.js";
import { createHash, randomUUID } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import { COMMUNITY_FILE_MAX, type CommunityFile } from "@academy/contracts";
import { limit } from "../../auth/ratelimit.js";
import { areaFor } from "../../community/access.js";
import { TooLargeError } from "../../storage/store.js";
import { HttpError, notFound } from "../../errors.js";

import type { CommunityContext } from "./context.js";
import { Id, IMAGE_TYPES, FILE_TYPES, sniff, UploadHeaders, canWrite, postOf } from "./shared.js";

// ── Pictures and attachments ──
export function postAreasFilesRoute(c: CommunityContext) {
  const { app, sql, redis, config, store, authed, actorOf } = c;
  app.post("/v1/community/areas/:id/files", { ...authed, bodyLimit: COMMUNITY_FILE_MAX }, async (req, reply) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      h = UploadHeaders.parse(req.headers);
    let filename: string;
    try {
      filename = decodeURIComponent(h["x-file-name"]).trim();
    } catch {
      throw new HttpError(400, "invalid_body", "invalid filename");
    }
    if (!filename || filename.length > 255 || /[\x00-\x1f\x7f/\\]/.test(filename))
      throw new HttpError(400, "invalid_body", "invalid filename");
    const area = await areaFor(sql, a, id);
    await canWrite(sql, a, area);
    await limit(redis, `community:upload:${a.accountId}`, 40, 10 * 60);
    const declared = FILE_TYPES.includes(h["x-file-type"]) ? h["x-file-type"] : "application/octet-stream";
    const fileId = randomUUID(),
      key = `community/${area.id}/${fileId}`;
    await sql`insert into community_files (id, area_id, uploader_id, object_key, filename, mime, bytes) values (${fileId}, ${area.id}, ${a.accountId}, ${key}, ${filename}, ${declared}, ${h["x-file-size"]})`;
    const hash = createHash("sha256");
    let head = Buffer.alloc(0);
    const inspect = new Transform({
      transform(chunk: Buffer, _e, done) {
        hash.update(chunk);
        if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
        done(null, chunk);
      },
    });
    const stream = req.body as Readable;
    const timer = setTimeout(() => stream.destroy(new Error("upload timeout")), 120_000);
    timer.unref();
    stream.once("error", (err) => inspect.destroy(err));
    try {
      const { bytes } = await store.put(key, stream.pipe(inspect), { maxBytes: h["x-file-size"] });
      if (bytes !== h["x-file-size"])
        throw new HttpError(400, "community_upload_size", "the file's size differs from what was announced");
      const found = sniff(head);
      // A declared picture or PDF must be one; anything else is kept as a download only.
      if ((IMAGE_TYPES.includes(declared) || declared === "application/pdf") && found !== declared)
        throw new HttpError(400, "community_upload_type", "the file does not match its type");
      const image = !!found && IMAGE_TYPES.includes(found) && found === declared;
      // Made by a model? What the uploader says, and what the file itself carries (ADR 0317). A signed file is another file: its own size and hash.
      const checked = await checkStoredUpload({ config, store }, key, bytes, declaredAi(req.headers));
      await sql`update community_files set state = 'ready', bytes = ${checked.bytes}, sha256 = ${checked.sha256 ?? hash.digest("hex")}, image = ${image}, ai_generated = ${checked.ai} where id = ${fileId}`;
      const file: CommunityFile = {
        id: fileId,
        filename,
        mime: declared,
        bytes: checked.bytes,
        image,
        ...(checked.ai ? { aiGenerated: true } : {}),
      };
      return reply.status(201).send({ file });
    } catch (err) {
      await sql`delete from community_files where id = ${fileId} and state = 'pending'`;
      if (err instanceof TooLargeError)
        throw new HttpError(413, "community_upload_size", "the file is larger than announced");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  });
}

/** A file is served to whoever may see its post (its uploader alone while unsent); pictures inline, the rest as download. */
export function getFilesRoute(c: CommunityContext) {
  const { app, sql, store, authed, actorOf } = c;
  app.get("/v1/community/files/:id", authed, async (req, reply) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params);
    const [f] = await sql<
      {
        objectKey: string;
        filename: string;
        mime: string;
        bytes: number;
        image: boolean;
        postId: string | null;
        uploaderId: string | null;
        areaId: string;
      }[]
    >`
      select object_key, filename, mime, bytes::int as bytes, image, post_id, uploader_id, area_id from community_files where id = ${id} and state = 'ready'`;
    if (!f) throw notFound("file");
    if (!f.postId) {
      if (f.uploaderId !== a.accountId) throw notFound("file");
      await areaFor(sql, a, f.areaId);
    } else {
      const { p, area } = await postOf(sql, a, f.postId);
      const [h] = await sql<{ hidden: boolean }[]>`select hidden from community_posts where id = ${p.id}`;
      if (p.deletedAt || (h!.hidden && p.authorId !== a.accountId && !area.moderates)) throw notFound("file");
    }
    const body = await store.get(f.objectKey);
    if (!body) throw notFound("file");
    return reply
      .header("Cache-Control", "private, max-age=300")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'; sandbox")
      .header(
        "Content-Disposition",
        `${f.image ? "inline" : "attachment"}; filename="download"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      )
      .header("Content-Length", f.bytes)
      .type(f.image ? f.mime : "application/octet-stream")
      .send(body);
  });
}
