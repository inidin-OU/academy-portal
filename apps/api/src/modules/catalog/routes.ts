/**
 * The catalog routes: courses, their lessons, who may take a course and whether it is listed, publishing and the
 * recorded versions. The parts are registered in this order on one app and share one context.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateCourseRequest,
  CreateLearningObjectRequest,
  CourseSettingsRequest,
  PublishCourseRequest,
  UpdateLearningObjectRequest,
  topics,
  type CourseDetail,
  type CourseVersionDetail,
  type CourseVersionView,
  type LearningObject,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { refuseUnlessOpen } from "../../knowledge/course-access.js";
import { appendEvent } from "../../events/outbox.js";
import { can, requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { ObjectStore } from "../../storage/store.js";
import * as repo from "./repo.js";
import { moduleRoutes } from "./module-routes.js";
import { publicContent, validateContent } from "./content.js";
import { ensureSkills } from "../../adaptive/mastery.js";
import { requireWhiteboard } from "../whiteboards/routes.js";
import { requireBanks } from "../learning/banks.js";
import { validateSessionContent } from "../live/attendance.js";
import { requireDiagram, requireQuestionDiagrams } from "../diagrams/routes.js";
import { seeingTrash } from "../../trash/trash.js";
import { courseDesignOf } from "../presentations/course-designs.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

/** Learners see content with quiz answers and explanations removed. */
function forLearner(course: CourseDetail): CourseDetail {
  const open = <M extends CourseDetail["modules"][number]>(m: M): M => ({
    ...m,
    learningObjects: m.learningObjects.map((lo) => ({ ...lo, content: publicContent(lo.type, lo.content) })),
  });
  // The ways of deep dives and choices (ADR 0559) are lessons like any: answers stay with the server there too.
  return {
    ...course,
    modules: course.modules.map(open),
    // A linked way that may not be used now is not shown (ADR 0559 addendum), nor a point left without ways.
    ...(course.branchPoints
      ? {
          branchPoints: course.branchPoints
            // A proposal of the course factory is the trainers' to decide, never the learners' to see.
            .filter((p) => !p.proposed)
            .map((p) => ({
              ...p,
              // Which course a way shows, and in how many classes it is off, is the trainers' business (ADR 0559).
              ways: p.ways
                .filter((w) => w.linked?.available !== false)
                .map(({ linked: _, classesOff: __, ...w }) => open(w)),
            }))
            .filter((p) => p.ways.length),
        }
      : {}),
  };
}

const IdParams = z.object({ id: z.uuid() });

/** A presentation item must point at one of the organisation's presentations. */
async function requirePresentation(tx: Tx, id: unknown) {
  const [p] = await tx`select id from presentations where id = ${String(id)}`;
  if (!p) throw new HttpError(400, "unknown_presentation", "choose one of your presentations");
}

const VersionParams = z.object({ id: z.uuid(), number: z.coerce.number().int().min(1) });

interface VersionRow {
  number: number;
  publishedAt: Date;
  publishedById: string | null;
  publishedByName: string | null;
  changeNote: string;
  retrain: boolean;
  retrainDueDays: number | null;
  automatic: boolean;
  backfilled: boolean;
}

const versionSelect = (tx: Tx) => tx`
  select v.number, v.published_at, v.published_by as published_by_id, u.name as published_by_name, v.change_note, v.retrain, v.retrain_due_days, v.automatic, v.backfilled, v.snapshot
  from course_versions v left join users u on u.id = v.published_by
`;

const toVersion = (r: VersionRow): CourseVersionView => ({
  number: r.number,
  publishedAt: r.publishedAt.toISOString(),
  publishedBy: r.publishedById ? { id: r.publishedById, name: r.publishedByName ?? "" } : null,
  changeNote: r.changeNote,
  retrain: r.retrain,
  retrainDueDays: r.retrainDueDays,
  automatic: r.automatic,
  backfilled: r.backfilled,
});

/**
 * Everyone with a valid round of a required training for the course trains again: a new round
 * with its own due date, and the course starts over for them (as a renewal does).
 */
async function retrain(tx: Tx, courseId: string, dueDays: number | null): Promise<number> {
  const opened = await tx<{ userId: string }[]>`
    insert into training_records (tenant_id, requirement_id, user_id, due_at)
    select distinct on (q.id, r.user_id) q.tenant_id, q.id, r.user_id, now() + make_interval(days => coalesce(${dueDays}::int, q.due_days))
    from training_requirements q
    join training_records r on r.requirement_id = q.id and r.status = 'completed' and (r.valid_until is null or r.valid_until > now())
    join team_members m on m.team_id = q.team_id and m.user_id = r.user_id
    join users u on u.id = r.user_id and u.erased_at is null and u.suspended_at is null
    where q.course_id = ${courseId} and q.archived_at is null
      and not exists (select 1 from training_records o where o.requirement_id = q.id and o.user_id = r.user_id and o.status = 'open')
    on conflict do nothing
    returning user_id
  `;
  const people = [...new Set(opened.map((o) => o.userId))];
  if (people.length) {
    // Lessons in the trash start over too (ADR 0326): a restore brings them back for the new round.
    await seeingTrash(
      tx,
      () => tx`
      delete from lo_progress where user_id in ${tx(people)}
        and learning_object_id in (select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id
          where m.course_id = ${courseId} or m.course_id in (
            -- A programme trained again starts its member courses over, as its renewal does (ADR 0042, 0564).
            select pc.course_id from program_courses pc join program_blocks b on b.id = pc.block_id where b.program_id = ${courseId}))
    `,
    );
    // A linked course's lessons start over too when they were learned only through this course (ADR 0559): not
    // what a person learned in that course itself or through another course that links it.
    await tx`
      delete from lo_progress p where p.user_id in ${tx(people)}
        and exists (select 1 from linked_lesson_progress l
          where l.user_id = p.user_id and l.learning_object_id = p.learning_object_id and l.course_id = ${courseId})
        and not exists (select 1 from linked_lesson_progress o
          where o.user_id = p.user_id and o.learning_object_id = p.learning_object_id and o.course_id <> ${courseId})
        and not course_access(
          (select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = p.learning_object_id),
          p.user_id)
    `;
  }
  return opened.length;
}

/**
 * The checks of a lesson's changed content, in this order: what an external standard holds is configured in its
 * own editor; what the content points at must be the organisation's own; a SCORM package and an attached video are
 * managed by their own imports.
 */
async function checkChangedContent(tx: Tx, existing: LearningObject, content: Record<string, unknown> | undefined) {
  if (existing.type === "external" && content)
    throw new HttpError(400, "standard_locked", "configure external learning content through its dedicated editor");
  if (content && existing.type === "session")
    await validateSessionContent(tx, (await repo.courseIdForModule(tx, existing.moduleId))!, content);
  if (content && existing.type === "presentation") await requirePresentation(tx, content.presentationId);
  if (content && existing.type === "whiteboard") await requireWhiteboard(tx, content.whiteboardId);
  if (content && existing.type === "quiz")
    await requireBanks(tx, content).then(() => requireQuestionDiagrams(tx, content));
  if (content && existing.type === "diagram") await requireDiagram(tx, content.diagramId);
  if (existing.type === "scorm" && content && content.packageId !== existing.content.packageId) {
    throw new HttpError(400, "scorm_locked", "the package is managed through the SCORM import");
  }
  if (existing.type === "video" && content && content.videoAssetId !== existing.content.videoAssetId) {
    throw new HttpError(400, "video_locked", "the attached video is managed through the video upload API");
  }
}

/** Route options: signed in. */
interface SignedIn {
  preHandler: [FastifyInstance["authenticate"]];
}

/** Route options: signed in, then allowed to teach. */
interface Authoring {
  preHandler: [FastifyInstance["authenticate"], ReturnType<typeof requirePermission>];
}

/** What the parts of the catalog routes share: the database, the live hub and the route options, built once. */
interface CatalogContext {
  sql: Sql;
  hub: RealtimeHub;
  authed: SignedIn;
  authoring: Authoring;
}

/** Courses and their lessons, settings, publishing and versions; the modules and the ways off the path first. */
export async function catalogRoutes(
  app: FastifyInstance,
  { sql, hub, store }: { sql: Sql; hub: RealtimeHub; store: ObjectStore },
) {
  const authed: SignedIn = { preHandler: [app.authenticate] };
  const authoring: Authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  // Modules, and the deep dives and choices off the main path (ADR 0559).
  await moduleRoutes(app, { sql, store });
  const ctx: CatalogContext = { sql, hub, authed, authoring };
  registerCourses(app, ctx);
  registerLessons(app, ctx);
  registerSettings(app, ctx);
  registerPublishing(app, ctx);
  registerVersions(app, ctx);
}

/** The courses one may see (drafts only for staff), one course, and a new course. */
function registerCourses(app: FastifyInstance, { sql, authed, authoring }: CatalogContext) {
  app.get("/v1/courses", authed, async (req) => {
    const includeDrafts = can(req.user, "teach");
    const courses = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      repo.listCourses(tx, { includeDrafts, userId: req.user.sub }),
    );
    return { courses };
  });

  app.get("/v1/courses/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    let staff = can(req.user, "teach");
    const course = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      // A person's own course made on request is the staff's only once shared (ADR 0161).
      const [own] = await tx<{ ownerUserId: string | null }[]>`select owner_user_id from courses where id = ${id}`;
      if (own?.ownerUserId && own.ownerUserId !== req.user.sub) staff = false;
      const c = await repo.getCourse(tx, id);
      // Learners cannot tell drafts or courses not open to them apart from missing ones.
      if (!c || (!staff && !(await repo.canAccess(tx, id, req.user.sub)))) return undefined;
      // Learners see the ways their classes have on, and linked ways only in their sources' audience (ADR 0559).
      const shown = staff ? c : await repo.forPerson(tx, c, req.user.sub);
      // The design all its lessons show (ADR 0590).
      return { ...shown, design: await courseDesignOf(tx, id) };
    });
    if (!course) throw notFound("course");
    return { course: staff ? course : forLearner(course) };
  });

  app.post("/v1/courses", authoring, async (req, reply) => {
    const body = parseBody(CreateCourseRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    const course = await withTenant(sql, { tenantId }, async (tx) => {
      const c = await repo.createCourse(tx, { tenantId, title: body.title, summary: body.summary, createdBy: userId });
      await appendEvent(
        tx,
        tenantId,
        "course.created",
        { courseId: c.id, title: c.title, createdBy: userId },
        `courses/${c.id}`,
      );
      return c;
    });
    return reply.status(201).send({ course });
  });
}

/** A module's lessons: adding, changing and deleting one. */
function registerLessons(app: FastifyInstance, { sql, authoring }: CatalogContext) {
  app.post("/v1/modules/:id/learning-objects", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateLearningObjectRequest, req.body);
    if (body.type === "external" && Object.keys(body.content).length)
      throw new HttpError(400, "standard_locked", "configure external learning content through its dedicated editor");
    body.content = validateContent(body.type, body.content);
    const tenantId = req.user.tid;
    const learningObject = await withTenant(sql, { tenantId }, async (tx) => {
      const courseId = await repo.courseIdForModule(tx, id);
      if (!courseId) throw notFound("module");
      if (body.type === "session") await validateSessionContent(tx, courseId, body.content);
      if (body.type === "presentation") await requirePresentation(tx, body.content.presentationId);
      if (body.type === "whiteboard") await requireWhiteboard(tx, body.content.whiteboardId);
      if (body.type === "quiz")
        await requireBanks(tx, body.content).then(() => requireQuestionDiagrams(tx, body.content));
      if (body.type === "diagram") await requireDiagram(tx, body.content.diagramId);
      const lo = await repo.addLearningObject(tx, { tenantId, moduleId: id, ...body });
      await ensureSkills(tx, tenantId, lo.skillTags);
      await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
      return lo;
    });
    return reply.status(201).send({ learningObject });
  });

  app.patch("/v1/learning-objects/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateLearningObjectRequest, req.body);
    const tenantId = req.user.tid;
    const learningObject = await withTenant(sql, { tenantId }, async (tx) => {
      const existing = await repo.getLearningObject(tx, id);
      if (!existing) throw notFound("learning object");
      const content = body.content === undefined ? undefined : validateContent(existing.type, body.content);
      await checkChangedContent(tx, existing, content);
      const lo = await repo.updateLearningObject(tx, id, { ...body, ...(content ? { content } : {}) });
      await ensureSkills(tx, tenantId, lo.skillTags);
      const courseId = (await repo.courseIdForModule(tx, lo.moduleId))!;
      await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
      return lo;
    });
    return { learningObject };
  });

  app.delete("/v1/learning-objects/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    await withTenant(sql, { tenantId }, async (tx) => {
      const deleted = await repo.deleteLearningObject(tx, id, req.user.sub);
      if (!deleted) throw notFound("learning object");
      await appendEvent(tx, tenantId, "course.updated", { courseId: deleted.courseId }, `courses/${deleted.courseId}`);
    });
    return reply.status(204).send();
  });
}

/** A course's settings: its title and description, who may take it, and whether and for how much it is listed publicly. */
function registerSettings(app: FastifyInstance, { sql, authoring }: CatalogContext) {
  /** The title, the description, who may take the course, and whether it is offered on the public catalog (and for how much). */
  app.patch("/v1/courses/:id/settings", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CourseSettingsRequest, req.body);
    const user = req.user;
    // Selling and publishing to the world is the organisation's decision.
    if (
      (body.listedPublicly !== undefined || body.priceCents !== undefined || body.currency !== undefined) &&
      !can(user, "manageOrg")
    ) {
      throw new HttpError(403, "forbidden", "only administrators can list courses publicly or set prices");
    }
    const course = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      // Open to the whole organisation or the world only if everyone may read its sources (ADR 0020).
      if (
        body.access === "organisation" ||
        body.listedPublicly === true ||
        (body.priceCents !== undefined && body.priceCents !== null)
      )
        await refuseUnlessOpen(tx, id);
      const [before] = await tx<{ title: string }[]>`select title from courses where id = ${id} for update`;
      const c = await repo.updateSettings(tx, id, body);
      if (!c) throw notFound("course");
      const { title, summary, ...settings } = body;
      const entry = { tenantId: user.tid, actorId: user.sub, target: `course:${id}` };
      if (Object.keys(settings).length)
        await audit(tx, { ...entry, action: "course.settings_changed", details: settings });
      if (title !== undefined)
        await audit(tx, { ...entry, action: "course.renamed", details: { from: before?.title, to: title } });
      if (summary !== undefined) {
        // The log says that the description changed, not its whole text.
        await audit(tx, { ...entry, action: "course.description_changed", details: { removed: summary === "" } });
      }
      // The AI's index reads the title and the description.
      if (title !== undefined || summary !== undefined)
        await appendEvent(tx, user.tid, "course.updated", { courseId: id }, `courses/${id}`);
      return c;
    });
    return { course };
  });
}

/** Publishing a course: a new version when it changed, retraining if asked, and the events for the first time. */
function registerPublishing(app: FastifyInstance, { sql, hub, authoring }: CatalogContext) {
  app.post("/v1/courses/:id/publish", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(PublishCourseRequest, req.body ?? {});
    const tenantId = req.user.tid;
    const actor = req.user.sub;
    let version: number | null = null;
    let retrained = 0;
    const course = await withTenant(sql, { tenantId }, async (tx) => {
      await tx`select id from courses where id = ${id} for update`;
      const existing = await repo.getCourse(tx, id);
      if (!existing) throw notFound("course");
      if (existing.status === "archived") throw new HttpError(409, "archived", "archived courses cannot be published");
      // Nothing the course factory proposed goes out unchecked (ADR 0559).
      if (existing.branchPoints?.some((p) => p.proposed))
        throw new HttpError(
          409,
          "proposals_open",
          "decide on the proposed deep dives first: take them over or throw them away",
        );
      const los = existing.modules.flatMap((m) => m.learningObjects);
      if (existing.kind === "program") {
        const [b] =
          await tx`select 1 from program_blocks b join program_courses pc on pc.block_id = b.id where b.program_id = ${id} limit 1`;
        if (!b) throw new HttpError(409, "empty_program", "add at least one block with a course before publishing");
      } else if (los.length === 0)
        throw new HttpError(409, "empty_course", "add at least one learning object before publishing");
      const published = await repo.markPublished(tx, id);
      // A version when the course changed since the last one (ADR 0040).
      const [v] = await tx<
        { n: number | null }[]
      >`select record_course_version(${id}, ${actor}, ${body.changeNote}, ${body.retrain}, ${body.retrainDueDays}) as n`;
      version = v?.n ?? null;
      if (version !== null && body.retrain) retrained = await retrain(tx, id, body.retrainDueDays);
      if (version !== null) {
        await audit(tx, {
          tenantId,
          actorId: actor,
          action: "course.version_published",
          target: `course:${id}`,
          details: { version, retrain: body.retrain, retrained },
        });
      }
      if (existing.status !== "published") {
        await appendEvent(
          tx,
          tenantId,
          "course.published",
          { courseId: id, title: published.title, learningObjectIds: los.map((lo) => lo.id) },
          `courses/${id}`,
        );
        for (const lo of los) {
          await appendEvent(
            tx,
            tenantId,
            "lo.published",
            { learningObjectId: lo.id, courseId: id, type: lo.type, title: lo.title, skillTags: lo.skillTags },
            `learning-objects/${lo.id}`,
          );
        }
      }
      return { ...existing, ...published };
    });
    // Let anyone viewing the course page refresh immediately.
    await hub
      .publish(topics.course(tenantId, id), { kind: "course.published", courseId: id })
      .catch(ignorePublishFailure);
    return { course, version, retrained };
  });
}

/** A course's recorded versions, and what it held at one. */
function registerVersions(app: FastifyInstance, { sql, authoring }: CatalogContext) {
  /** A course's versions, newest first (authors and administrators). */
  app.get("/v1/courses/:id/versions", authoring, async (req): Promise<{ versions: CourseVersionView[] }> => {
    const { id } = IdParams.parse(req.params);
    const rows = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [c] = await tx`select id from courses where id = ${id}`;
      if (!c) throw notFound("course");
      return tx<VersionRow[]>`${versionSelect(tx)} where v.course_id = ${id} order by v.number desc`;
    });
    return { versions: rows.map(toVersion) };
  });

  /** What the course held at a version. */
  app.get("/v1/courses/:id/versions/:number", authoring, async (req): Promise<{ version: CourseVersionDetail }> => {
    const { id, number } = VersionParams.parse(req.params);
    const [row] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<(VersionRow & { snapshot: CourseVersionDetail["snapshot"] })[]>`
      ${versionSelect(tx)} where v.course_id = ${id} and v.number = ${number}
    `,
    );
    if (!row) throw notFound("version");
    return { version: { ...toVersion(row), snapshot: row.snapshot } };
  });
}
