/** Courses in a mentoring workspace: the mentor assigns them, the mentee suggests, both see the progress. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AssignMentoringCourseRequest,
  UpdateMentoringCourseRequest,
  topics,
  type MentoringCourseAssignment,
  type MentoringCourseRef,
  type MentoringEvent,
} from "@academy/contracts";
import { isUniqueViolation, withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { refuseWithoutAccess } from "../../knowledge/course-access.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { coverUrl } from "../catalog/repo.js";
import { activeOnly, member, type Member } from "./access.js";
import { openForPerson } from "../catalog/lifecycle.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const AssignmentParams = z.object({ id: z.uuid(), assignmentId: z.uuid() });
const OptionsQuery = z.object({ q: z.string().trim().max(100).default("") });
/** Course choices shown at once (the search narrows them). */
const OPTIONS_SHOWN = 30;

interface AssignmentRow {
  id: string;
  courseId: string;
  title: string;
  coverKey: string | null;
  assigneeId: string;
  milestoneId: string | null;
  dueOn: string | null;
  status: MentoringCourseAssignment["status"];
  progress: number;
  lastActivityAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
}

const toAssignment = (a: AssignmentRow): MentoringCourseAssignment => ({
  id: a.id,
  course: { id: a.courseId, title: a.title, coverUrl: coverUrl(a.coverKey) },
  assigneeId: a.assigneeId,
  milestoneId: a.milestoneId,
  dueOn: a.dueOn,
  status: a.status,
  progress: a.progress,
  lastActivityAt: a.lastActivityAt?.toISOString() ?? null,
  createdBy: a.createdBy,
  createdAt: a.createdAt.toISOString(),
});

/** The workspace's courses with the assignee's progress: a percentage and when they last learned there. */
async function assignments(tx: Tx, workspaceId: string): Promise<MentoringCourseAssignment[]> {
  const rows = await tx<AssignmentRow[]>`
    select a.id, a.course_id, c.title, c.cover_key, a.assignee_id, a.milestone_id, to_char(a.due_on, 'YYYY-MM-DD') as due_on, a.status,
           mentoring_course_progress(a.course_id, a.assignee_id) as progress,
           (select max(p.updated_at) from lo_progress p join learning_objects lo on lo.id = p.learning_object_id
              join course_modules m on m.id = lo.module_id
            where m.course_id = a.course_id and p.user_id = a.assignee_id) as last_activity_at,
           a.created_by, a.created_at
    from mentoring_course_assignments a join courses c on c.id = a.course_id
    where a.workspace_id = ${workspaceId}
    order by (a.status = 'suggested'), a.created_at
  `;
  return rows.map(toAssignment);
}

/** Gives the person the course, as a trainer's assignment does; a purchase or registration stays what it was. */
async function enrol(tx: Tx, tenantId: string, courseId: string, userId: string, dueOn: string | null) {
  // Only if the person may read the course's sources (ADR 0020), and not into a paused course (ADR 0566).
  if (!(await openForPerson(tx, courseId, userId))) throw notFound("course");
  await refuseWithoutAccess(tx, courseId, [userId]);
  await tx`
    insert into course_enrollments (tenant_id, course_id, user_id, source, due_on)
    values (${tenantId}, ${courseId}, ${userId}, 'assigned', ${dueOn}::date)
    on conflict (course_id, user_id) do update set status = 'active'
  `;
}

/** What the mentoring course route groups share, built once per registration. */
function mentoringCourseContext(app: FastifyInstance, { sql, hub }: { sql: Sql; hub: RealtimeHub }) {
  const authed = { preHandler: [app.authenticate] };
  const scoped = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const changed = (tenantId: string, w: Member) => {
    // Course progress feeds the milestones too.
    const events: MentoringEvent[] = [
      { kind: "mentoring.courses", workspaceId: w.id },
      { kind: "mentoring.plan", workspaceId: w.id },
    ];
    return Promise.all(
      [w.mentorId, w.menteeId].flatMap((u) =>
        events.map((e) => hub.publish(topics.user(tenantId, u), e).catch(ignorePublishFailure)),
      ),
    );
  };

  async function change(user: { tid: string; sub: string }, id: string, fn: (tx: Tx, w: Member) => Promise<void>) {
    let result: { assignments: MentoringCourseAssignment[]; w: Member };
    try {
      result = await withTenant(sql, scoped(user), async (tx) => {
        const w = await member(tx, user.sub, id);
        activeOnly(w);
        await fn(tx, w);
        await tx`update mentoring_workspaces set updated_at = now() where id = ${id}`;
        return { assignments: await assignments(tx, id), w };
      });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(409, "already_assigned", "this course is already in the workspace for that person");
      throw err;
    }
    await changed(user.tid, result.w);
    return { assignments: result.assignments };
  }

  return { sql, authed, scoped, change };
}

type MentoringCourseContext = ReturnType<typeof mentoringCourseContext>;

/** The workspace's courses, the courses to pick from, and adding one. */
function registerCourseListRoutes(app: FastifyInstance, shared: MentoringCourseContext): void {
  const { sql, authed, scoped, change } = shared;
  app.get("/v1/mentoring/workspaces/:id/courses", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      await member(tx, user.sub, id);
      return { assignments: await assignments(tx, id) };
    });
  });

  /** Published courses of the organisation to pick from, searched by title. */
  app.get("/v1/mentoring/workspaces/:id/course-options", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { q } = OptionsQuery.parse(req.query);
    const user = req.user;
    const courses = await withTenant(sql, scoped(user), async (tx) => {
      await member(tx, user.sub, id);
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const rows = await tx<{ id: string; title: string; coverKey: string | null }[]>`
        select id, title, cover_key from courses
        where status = 'published' and deactivated_at is null ${q ? tx`and title ilike ${like}` : tx``}
        order by title limit ${OPTIONS_SHOWN}
      `;
      return rows.map((c): MentoringCourseRef => ({ id: c.id, title: c.title, coverUrl: coverUrl(c.coverKey) }));
    });
    return { courses };
  });

  app.post("/v1/mentoring/workspaces/:id/courses", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(AssignMentoringCourseRequest, req.body);
    const user = req.user;
    const result = await change(user, id, async (tx, w) => {
      if (body.assigneeId !== w.mentorId && body.assigneeId !== w.menteeId)
        throw new HttpError(400, "bad_assignee", "a course is for the mentor or the mentee");
      const [course] = await tx`select 1 from courses where id = ${body.courseId} and status = 'published'`;
      if (!course) throw notFound("course");
      if (body.milestoneId) {
        const [m] =
          await tx`select 1 from mentoring_milestones where id = ${body.milestoneId} and workspace_id = ${id}`;
        if (!m) throw notFound("milestone");
      }
      const assigning = w.mentorId === user.sub;
      await tx`
        insert into mentoring_course_assignments (tenant_id, workspace_id, course_id, assignee_id, milestone_id, due_on, status, created_by)
        values (${user.tid}, ${id}, ${body.courseId}, ${body.assigneeId}, ${body.milestoneId ?? null}, ${body.dueOn ?? null},
                ${assigning ? "assigned" : "suggested"}, ${user.sub})
      `;
      if (assigning) await enrol(tx, user.tid, body.courseId, body.assigneeId, body.dueOn ?? null);
    });
    return reply.status(201).send(result);
  });
}

/** Changing a course of the workspace, and taking it out. */
function registerCourseChangeRoutes(app: FastifyInstance, shared: MentoringCourseContext): void {
  const { authed, change } = shared;
  app.patch("/v1/mentoring/workspaces/:id/courses/:assignmentId", authed, async (req) => {
    const { id, assignmentId } = AssignmentParams.parse(req.params);
    const body = parseBody(UpdateMentoringCourseRequest, req.body);
    const user = req.user;
    return change(user, id, async (tx, w) => {
      if (w.mentorId !== user.sub) throw forbidden();
      const [a] = await tx<{ courseId: string; assigneeId: string; dueOn: string | null }[]>`
        select course_id, assignee_id, to_char(due_on, 'YYYY-MM-DD') as due_on from mentoring_course_assignments where id = ${assignmentId} and workspace_id = ${id}
      `;
      if (!a) throw notFound("course assignment");
      if (body.milestoneId) {
        const [m] =
          await tx`select 1 from mentoring_milestones where id = ${body.milestoneId} and workspace_id = ${id}`;
        if (!m) throw notFound("milestone");
      }
      const set: Record<string, unknown> = {};
      if (body.milestoneId !== undefined) set.milestoneId = body.milestoneId;
      if (body.dueOn !== undefined) set.dueOn = body.dueOn;
      if (body.assign) set.status = "assigned";
      if (Object.keys(set).length)
        await tx`update mentoring_course_assignments set ${tx(set)} where id = ${assignmentId}`;
      if (body.assign) await enrol(tx, user.tid, a.courseId, a.assigneeId, body.dueOn ?? a.dueOn);
    });
  });

  /** The mentor takes a course out of the workspace (the person keeps access); the mentee withdraws a suggestion. */
  app.delete("/v1/mentoring/workspaces/:id/courses/:assignmentId", authed, async (req) => {
    const { id, assignmentId } = AssignmentParams.parse(req.params);
    const user = req.user;
    return change(user, id, async (tx, w) => {
      const [a] = await tx<{ status: string; createdBy: string | null }[]>`
        select status, created_by from mentoring_course_assignments where id = ${assignmentId} and workspace_id = ${id}
      `;
      if (!a) throw notFound("course assignment");
      if (w.mentorId !== user.sub && !(a.status === "suggested" && a.createdBy === user.sub)) throw forbidden();
      await tx`delete from mentoring_course_assignments where id = ${assignmentId}`;
    });
  });
}

/**
 * Courses in a mentoring workspace. The mentor assigns courses to the mentee (or to themselves) and
 * so enrols them; the mentee suggests. Both see the progress in these courses, and only that.
 */
export async function mentoringCourseRoutes(app: FastifyInstance, deps: { sql: Sql; hub: RealtimeHub }) {
  const shared = mentoringCourseContext(app, deps);
  registerCourseListRoutes(app, shared);
  registerCourseChangeRoutes(app, shared);
}
