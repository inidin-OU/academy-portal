import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { CopyWayRequest, UpdateLinkRequest, type CopyWayResult, type LearningObjectType } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { ObjectStore } from "../../storage/store.js";
import { copyLessonPictures, copyVideoAsset } from "../../media/copy.js";
import * as repo from "./repo.js";

// Linked and copied deep dives and ways (ADR 0559 addendum).

const IdParams = z.object({ id: z.uuid() });

/** Lessons with packages of their own or tied to the course's live sessions: they are linked, not copied. */
const NOT_COPIED: ReadonlySet<LearningObjectType> = new Set(["scorm", "external", "session"]);

/**
 * Makes a way show another course, frozen on its newest version. Refused (400 `link_not_allowed`) unless that course
 * may be linked now: published, a course, of this organisation, not this course, no price, in no offer.
 */
export async function linkWay(tx: Tx, wayId: string, linkedCourseId: string): Promise<void> {
  const [way] = await tx<{ courseId: string }[]>`select course_id from course_modules where id = ${wayId}`;
  if (!way || way.courseId === linkedCourseId)
    throw new HttpError(400, "link_not_allowed", "a way can't show its own course");
  await tx`
    update course_modules set linked_course_id = ${linkedCourseId}, linked_version_id = current_course_version(${linkedCourseId})
    where id = ${wayId} and exists (select 1 from courses where id = ${linkedCourseId})`;
  const [ok] = await tx<{ ok: boolean }[]>`select course_link_ok(${wayId}) as ok`;
  if (!ok?.ok)
    throw new HttpError(
      400,
      "link_not_allowed",
      "only a published course of your organisation without a price and in no offer can be linked",
    );
}

/** Whose completion changing the course makes or takes away; the change is kept only when not a dry run. */
type Measure = (tx: Tx, courseId: string, dryRun: boolean, change: () => Promise<void>) => Promise<unknown>;

export async function linkRoutes(
  app: FastifyInstance,
  {
    sql,
    store,
    authoring,
    measured,
  }: { sql: Sql; store: ObjectStore; authoring: { preHandler: preHandlerHookHandler[] }; measured: Measure },
) {
  /** Takes over the linked course's newest version; answers whose completion that changes. */
  app.post("/v1/modules/:id/link-update", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateLinkRequest, req.body);
    const tenantId = req.user.tid;
    return withTenant(sql, { tenantId }, async (tx) => {
      const [w] = await tx<{ courseId: string; linkedCourseId: string | null; current: boolean }[]>`
        select course_id, linked_course_id, linked_version_id = current_course_version(linked_course_id) as current
        from course_modules where id = ${id}`;
      if (!w) throw notFound("module");
      if (!w.linkedCourseId) throw new HttpError(409, "not_linked", "this way shows lessons of its own");
      if (w.current) throw new HttpError(409, "link_up_to_date", "the way already shows the newest version");
      const result = await measured(tx, w.courseId, body.dryRun, async () => {
        await linkWay(tx, id, w.linkedCourseId!);
      });
      if (!body.dryRun)
        await appendEvent(tx, tenantId, "course.updated", { courseId: w.courseId }, `courses/${w.courseId}`);
      return result;
    });
  });

  /**
   * Copies a deep dive or a way into another course of the organisation, as a deep dive there: its lessons (videos
   * as copies of their own), or – for a linked way – the same link. Lessons with packages or live sessions are not
   * copied and named in the answer.
   */
  app.post("/v1/modules/:id/copy-to", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CopyWayRequest, req.body);
    const user = req.user;
    const result = await withTenant(sql, { tenantId: user.tid }, async (tx): Promise<CopyWayResult> => {
      const [w] = await tx<
        { title: string; teaser: string; linkedCourseId: string | null; branchPointId: string | null }[]
      >`
        select title, teaser, linked_course_id, branch_point_id from course_modules where id = ${id}`;
      if (!w?.branchPointId) throw notFound("deep dive or way");
      if (!(await repo.getCourse(tx, body.courseId))) throw notFound("course");
      // A member's personal course is theirs (ADR 0161): nothing is copied out of it or into it.
      const [personal] = await tx`
        select 1 from courses c where (c.id = ${body.courseId} or c.id = (select course_id from course_modules where id = ${id}))
          and (c.owner_user_id is not null or c.owner_account_id is not null)`;
      if (personal) throw new HttpError(400, "personal_course", "a personal course is not copied from or into");
      await repo.requireAnchor(tx, body.courseId, {
        moduleId: body.anchorModuleId,
        learningObjectId: body.anchorLearningObjectId,
      });
      const pointId = await repo.addBranchPoint(tx, {
        tenantId: user.tid,
        courseId: body.courseId,
        kind: "deepening",
        anchorModuleId: body.anchorModuleId,
        anchorLearningObjectId: body.anchorLearningObjectId,
      });
      const copy = await repo.addModule(tx, { tenantId: user.tid, courseId: body.courseId, title: w.title });
      await repo.setWay(tx, copy.id, { branchPointId: pointId, teaser: w.teaser });
      if (w.linkedCourseId) {
        if (w.linkedCourseId === body.courseId)
          throw new HttpError(400, "link_not_allowed", "a way can't show its own course");
        await linkWay(tx, copy.id, w.linkedCourseId);
        return { branchPointId: pointId, copied: 0, skipped: [] };
      }
      const made = await copyLessons(tx, store, {
        from: id,
        to: copy.id,
        courseId: body.courseId,
        tenantId: user.tid,
        createdBy: user.sub,
      });
      await appendEvent(tx, user.tid, "course.updated", { courseId: body.courseId }, `courses/${body.courseId}`);
      return { branchPointId: pointId, ...made };
    });
    return reply.status(201).send(result);
  });
}

/** The lessons of one module copied into another, in order; videos get copies of their own. */
async function copyLessons(
  tx: Tx,
  store: ObjectStore,
  {
    from,
    to,
    courseId,
    tenantId,
    createdBy,
  }: { from: string; to: string; courseId: string; tenantId: string; createdBy: string },
): Promise<{ copied: number; skipped: { title: string; type: string }[] }> {
  const lessons = await tx<
    {
      type: LearningObjectType;
      title: string;
      durationSeconds: number;
      skillTags: string[];
      content: Record<string, unknown>;
    }[]
  >`select type, title, duration_seconds, skill_tags, content from learning_objects where module_id = ${from} order by position`;
  const skipped: { title: string; type: string }[] = [];
  let copied = 0;
  const pictures = new Map<string, string>();
  for (const lo of lessons) {
    if (NOT_COPIED.has(lo.type)) {
      skipped.push({ title: lo.title, type: lo.type });
      continue;
    }
    const video = lo.type === "video" && typeof lo.content.videoAssetId === "string" ? lo.content.videoAssetId : null;
    // The pictures its text shows get copies of their own in the target course (ADR 0562).
    const content = await copyLessonPictures(tx, store, { tenantId, courseId, content: lo.content, copied: pictures });
    const added = await repo.addLearningObject(tx, {
      tenantId,
      moduleId: to,
      type: lo.type,
      title: lo.title,
      durationSeconds: lo.durationSeconds,
      skillTags: lo.skillTags,
      content: video ? { ...content, videoAssetId: undefined } : content,
    });
    if (video) {
      const copyId = await copyVideoAsset(tx, store, {
        tenantId,
        assetId: video,
        learningObjectId: added.id,
        createdBy,
      });
      if (copyId) await repo.updateLearningObject(tx, added.id, { content: { ...content, videoAssetId: copyId } });
    }
    copied++;
  }
  return { copied, skipped };
}
