import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { z } from "zod";
import { LESSON_PICTURE_TYPES, type LessonPicture } from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { assertMediaFits } from "../../billing/plans.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { LESSON_PICTURE_PATH } from "../../knowledge/own-pictures.js";
import {
  INPUT,
  keepLessonPicture,
  PICTURE_CONTENT_TYPES,
  PictureRefused,
  uploadedPicture,
  type LessonPictureExt,
} from "../../media/lesson-picture-files.js";
import { mayViewLessonPicture } from "../../media/lesson-pictures.js";
import { declaredAi } from "../../media/uploads.js";
import { readAll } from "../../storage/images.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";

const IdParams = z.object({ id: z.uuid() });
const PictureParams = z.object({ id: z.uuid(), pictureId: z.uuid() });
/** Uploads a person may make in an hour, in every course together. */
const UPLOADS_PER_HOUR = 120;
const uploads = new Map<string, { hour: number; n: number }>();
function uploadAllowed(who: string, now = Date.now()): boolean {
  const hour = Math.floor(now / 3_600_000);
  const seen = uploads.get(who);
  if (!seen || seen.hour !== hour) {
    if (uploads.size > 10_000) uploads.clear();
    uploads.set(who, { hour, n: 1 });
    return true;
  }
  seen.n += 1;
  return seen.n <= UPLOADS_PER_HOUR;
}

const urlOf = (storageKey: string) => `/v1/${storageKey}`;
type Deps = { sql: Sql; store: ObjectStore; config: Config };

/**
 * Pictures in a course's lessons (ADR 0409, ADR 0562). Trainers upload them in the lesson text's editor (checked and
 * drawn anew, media/lesson-picture-files.ts), see the course's pictures with where they are used, and delete one at
 * once (also from the recorded versions that show it: there its description stands instead). Served only to whoever
 * may open the course's lessons (mayViewLessonPicture); everyone else gets the answer of a picture that doesn't
 * exist. Kept by the browser for a few minutes only, so a person who loses the course soon stops seeing them.
 * Registered inside coverRoutes.
 */
export async function lessonPictureRoutes(app: FastifyInstance, deps: Deps) {
  // The picture's own bytes as the body; what they are is read from them, not from this type.
  for (const type of LESSON_PICTURE_TYPES) {
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  }

  uploadRoute(app, deps);
  courseRoutes(app, deps);
  serveRoute(app, deps);
}

/** Upload: checked, drawn anew, counted into the media storage, kept with its row. */
function uploadRoute(app: FastifyInstance, { sql, store, config }: Deps) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  app.post(
    "/v1/courses/:id/lesson-pictures",
    { ...authoring, bodyLimit: INPUT.bytes + 1024 },
    async (req, reply): Promise<{ picture: LessonPicture }> => {
      const { id } = IdParams.parse(req.params);
      const user = req.user;
      const [course] = await withTenant(
        sql,
        { tenantId: user.tid },
        (tx) => tx`select 1 from courses where id = ${id}`,
      );
      if (!course) throw notFound("course");
      if (!uploadAllowed(user.sub))
        throw new HttpError(429, "too_many_attempts", "too many pictures in an hour; wait a while and try again");
      let bytes: Buffer;
      try {
        bytes = await readAll(req.body as Readable, INPUT.bytes);
      } catch (err) {
        if (err instanceof TooLargeError)
          throw new HttpError(413, "image_too_large", "the picture is larger than 10 MB");
        throw err;
      }
      // The plan's media storage (ADR 0098): full before the upload, or full with it.
      await assertMediaFits(sql, user.tid, 0);
      let picture: Awaited<ReturnType<typeof uploadedPicture>>;
      try {
        picture = await uploadedPicture(config, bytes, declaredAi(req.headers));
      } catch (err) {
        if (err instanceof PictureRefused)
          throw new HttpError(err.code === "image_too_large" ? 413 : 415, err.code, err.message);
        throw err;
      }
      await assertMediaFits(sql, user.tid, picture.data.length);
      const kept = await keepLessonPicture(
        { sql, store },
        { tenantId: user.tid, courseId: id, picture, source: "upload", ai: picture.ai, uploadedBy: user.sub },
      );
      return reply.status(201).send({
        picture: {
          id: kept.id,
          url: kept.url,
          width: picture.width,
          height: picture.height,
          sizeBytes: picture.data.length,
          createdAt: new Date().toISOString(),
          source: "upload",
          aiGenerated: picture.ai,
          lessons: 0,
          inVersion: false,
        },
      });
    },
  );
}

/** The course's pictures, and deleting one. */
function courseRoutes(app: FastifyInstance, { sql, store }: Deps) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  /** The course's pictures, newest first, with how many lessons of the organisation name each and whether a version does. */
  app.get("/v1/courses/:id/lesson-pictures", authoring, async (req): Promise<{ pictures: LessonPicture[] }> => {
    const { id } = IdParams.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [course] = await tx`select 1 from courses where id = ${id}`;
      if (!course) throw notFound("course");
      const rows = await tx<
        {
          id: string;
          storageKey: string;
          width: number;
          height: number;
          sizeBytes: string;
          createdAt: Date;
          source: LessonPicture["source"];
          aiGenerated: boolean;
          lessons: number;
          inVersion: boolean;
        }[]
      >`
        select p.id, p.storage_key, p.width, p.height, p.size_bytes, p.created_at, p.source, p.ai_generated,
          (select count(*)::int from learning_objects lo
            where lo.tenant_id = p.tenant_id and position('/v1/' || p.storage_key in lo.content::text) > 0) as lessons,
          exists (select 1 from course_versions v where v.tenant_id = p.tenant_id
            and position('/v1/' || p.storage_key in v.snapshot::text) > 0) as in_version
        from lesson_pictures p where p.course_id = ${id}
        order by p.created_at desc limit 500`;
      return {
        pictures: rows.map((r) => ({
          id: r.id,
          url: urlOf(r.storageKey),
          width: r.width,
          height: r.height,
          sizeBytes: Number(r.sizeBytes),
          createdAt: r.createdAt.toISOString(),
          source: r.source,
          aiGenerated: r.aiGenerated,
          lessons: r.lessons,
          inVersion: r.inVersion,
        })),
      };
    });
  });

  /**
   * Deletes a picture at once and for good (a person in it asked, or the storage is needed): its file and its row.
   * Lessons and versions that name it show its description instead.
   */
  app.delete("/v1/courses/:id/lesson-pictures/:pictureId", authoring, async (req, reply) => {
    const { id, pictureId } = PictureParams.parse(req.params);
    const [gone] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ storageKey: string }[]>`
        delete from lesson_pictures where id = ${pictureId} and course_id = ${id} returning storage_key`,
    );
    if (!gone) throw notFound("picture");
    await store.deletePrefix(gone.storageKey);
    return reply.status(204).send();
  });
}

/** Serving one, to whoever may open the course's lessons. */
function serveRoute(app: FastifyInstance, { sql, store }: Deps) {
  app.get("/v1/lesson-pictures/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const path = (req.params as { "*": string })["*"];
    const missing = () =>
      reply.status(404).header("cache-control", "no-store").send({ error: "not_found", message: "not found" });
    const [, tenantId, courseId, , ext] = LESSON_PICTURE_PATH.exec(path) ?? [];
    if (!tenantId || !courseId || !ext) return missing();
    const storageKey = `lesson-pictures/${path}`;
    // A picture that isn't there costs no search of the lessons below.
    if ((await store.size(storageKey)) === null) return missing();
    const picture = { tenantId, courseId, path: `/v1/${storageKey}` };
    if (!(await mayViewLessonPicture(sql, req.mediaViewer, picture))) return missing();
    const [row] = await withTenant(
      sql,
      { tenantId, system: true },
      (tx) =>
        tx<{ aiGenerated: boolean }[]>`select ai_generated from lesson_pictures where storage_key = ${storageKey}`,
    );
    const stream = await store.get(storageKey);
    if (!stream) return missing();
    // The web app reads it from another host (the API's) to label the picture as made by a model.
    if (row?.aiGenerated) reply.header("x-ai-generated", "1").header("access-control-expose-headers", "x-ai-generated");
    return reply
      .header("content-type", PICTURE_CONTENT_TYPES[ext as LessonPictureExt])
      .header("x-content-type-options", "nosniff")
      .header("content-disposition", "inline")
      .header("cache-control", "private, max-age=600")
      .send(stream);
  });
}
