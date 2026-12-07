/** The course freshness routes: alerts when knowledge sources change, lesson revisions and their review. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CourseFreshness, CourseSourceAlertView, LessonRevisionView, OutdatedCourse } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { applyRevision, confirmLessonCurrent } from "../../knowledge/freshness.js";

const CourseParams = z.object({ id: z.uuid() });
const LessonParams = z.object({ id: z.uuid(), loId: z.uuid() });
const RevisionParams = z.object({ id: z.uuid() });

type RevisionRow = Omit<LessonRevisionView, "createdAt" | "updatedAt"> & { createdAt: Date; updatedAt: Date };
const toRevision = (r: RevisionRow): LessonRevisionView => ({
  ...r,
  body: r.status === "ready" ? r.body : null,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** The lesson must belong to the course and have been drafted from knowledge. */
async function lessonOf(tx: Tx, courseId: string, learningObjectId: string): Promise<void> {
  const [lo] = await tx`
    select 1 from learning_objects lo join course_modules m on m.id = lo.module_id
    where lo.id = ${learningObjectId} and m.course_id = ${courseId}
  `;
  if (!lo) throw notFound("lesson");
}

/** The route options: course authors. */
function freshnessOptions(app: FastifyInstance) {
  return { authoring: { preHandler: [app.authenticate, requirePermission("teach")] } };
}

/** What the parts of the freshness routes share: the database and the route options, built once. */
type FreshnessContext = { sql: Sql } & ReturnType<typeof freshnessOptions>;

/** Keeping courses drafted from knowledge current (ADR 0019): alerts, revisions, confirmation. */
export async function courseFreshnessRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const ctx: FreshnessContext = { sql, ...freshnessOptions(app) };
  registerFreshnessViews(app, ctx);
  registerRevisions(app, ctx);
}

/** What is out of date: a course's alerts and revisions, and the courses with changed sources. */
function registerFreshnessViews(app: FastifyInstance, { sql, authoring }: FreshnessContext) {
  app.get("/v1/courses/:id/freshness", authoring, async (req): Promise<CourseFreshness> => {
    const { id } = CourseParams.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [course] = await tx`select 1 from courses where id = ${id}`;
      if (!course) throw notFound("course");
      const alerts = await tx<
        (Omit<CourseSourceAlertView, "createdAt" | "document"> & {
          documentId: string | null;
          documentTitle: string;
          link: string | null;
          createdAt: Date;
        })[]
      >`
        select a.id, a.learning_object_id, lo.title as lesson_title, a.kind, a.created_at,
          d.id as document_id, coalesce(d.title, s.document_title) as document_title, d.link
        from course_source_alerts a
        join course_sources s on s.id = a.course_source_id
        join learning_objects lo on lo.id = a.learning_object_id
        left join knowledge_documents d on d.id = s.document_id
        where a.course_id = ${id} and a.status = 'open'
        order by a.created_at
      `;
      const revisions = await tx<RevisionRow[]>`
        select id, learning_object_id, status, body, error, created_at, updated_at from lesson_revisions
        where course_id = ${id} and status in ('queued', 'running', 'ready', 'failed')
          and not exists (select 1 from lesson_revisions n where n.learning_object_id = lesson_revisions.learning_object_id and n.created_at > lesson_revisions.created_at)
        order by created_at
      `;
      return {
        alerts: alerts.map(({ documentId, documentTitle, link, createdAt, ...a }) => ({
          ...a,
          document: { id: documentId, title: documentTitle, link },
          createdAt: createdAt.toISOString(),
        })),
        revisions: revisions.map(toRevision),
      };
    });
  });

  /** Courses with lessons whose sources changed, for the course list. */
  app.get("/v1/knowledge/outdated-courses", authoring, async (req): Promise<{ courses: OutdatedCourse[] }> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows = await tx<(Omit<OutdatedCourse, "since"> & { since: Date })[]>`
        select c.id as course_id, c.title, count(distinct a.learning_object_id)::int as lessons, min(a.created_at) as since
        from course_source_alerts a join courses c on c.id = a.course_id
        where a.status = 'open'
        group by c.id order by min(a.created_at)
      `;
      return { courses: rows.map((r) => ({ ...r, since: r.since.toISOString() })) };
    }),
  );
}

/** Revising a lesson, applying or dismissing the revision, and confirming the lesson is current. */
function registerRevisions(app: FastifyInstance, { sql, authoring }: FreshnessContext) {
  /** Drafts the lesson again from its sources' current content; the course stays as it is until applied. */
  app.post(
    "/v1/courses/:id/lessons/:loId/revise",
    authoring,
    async (req, reply): Promise<{ revision: LessonRevisionView }> => {
      const { id, loId } = LessonParams.parse(req.params);
      const { tid: tenantId, sub: userId } = req.user;
      const revision = await withTenant(sql, { tenantId }, async (tx) => {
        await lessonOf(tx, id, loId);
        const [sourced] = await tx`select 1 from course_sources where learning_object_id = ${loId} limit 1`;
        if (!sourced)
          throw new HttpError(
            409,
            "not_from_knowledge",
            "this lesson wasn't drafted from the organisation's knowledge",
          );
        const [active] =
          await tx`select 1 from lesson_revisions where learning_object_id = ${loId} and status in ('queued', 'running', 'ready')`;
        if (active)
          throw new HttpError(
            409,
            "revision_active",
            "a revision of this lesson is already being made or waiting for review",
          );
        const [row] = await tx<RevisionRow[]>`
        insert into lesson_revisions (tenant_id, course_id, learning_object_id, created_by) values (${tenantId}, ${id}, ${loId}, ${userId})
        returning id, learning_object_id, status, body, error, created_at, updated_at
      `;
        await audit(tx, {
          tenantId,
          actorId: userId,
          action: "course.lesson_revision_requested",
          target: `learning_object:${loId}`,
        });
        return toRevision(row!);
      });
      reply.status(202);
      return { revision };
    },
  );

  app.post("/v1/lesson-revisions/:id/apply", authoring, async (req): Promise<{ ok: true }> => {
    const { id } = RevisionParams.parse(req.params);
    const { tid: tenantId, sub: userId } = req.user;
    await withTenant(sql, { tenantId }, async (tx) => {
      const { learningObjectId } = await applyRevision(tx, tenantId, id);
      await audit(tx, {
        tenantId,
        actorId: userId,
        action: "course.lesson_revision_applied",
        target: `learning_object:${learningObjectId}`,
      });
    });
    return { ok: true };
  });

  app.post("/v1/lesson-revisions/:id/dismiss", authoring, async (req): Promise<{ ok: true }> => {
    const { id } = RevisionParams.parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const done =
        await tx`update lesson_revisions set status = 'dismissed', updated_at = now() where id = ${id} and status in ('ready', 'failed', 'queued') returning id`;
      if (!done.length) throw notFound("revision");
    });
    return { ok: true };
  });

  /** The author updated the lesson themself (or it needs no change): it is current again, the alerts close. */
  app.post("/v1/courses/:id/lessons/:loId/confirm-current", authoring, async (req): Promise<{ resolved: number }> => {
    const { id, loId } = LessonParams.parse(req.params);
    const { tid: tenantId, sub: userId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      await lessonOf(tx, id, loId);
      const resolved = await confirmLessonCurrent(tx, loId, userId);
      await tx`update lesson_revisions set status = 'dismissed', updated_at = now() where learning_object_id = ${loId} and status in ('ready', 'failed')`;
      await audit(tx, {
        tenantId,
        actorId: userId,
        action: "course.lesson_confirmed_current",
        target: `learning_object:${loId}`,
      });
      return { resolved };
    });
  });
}
