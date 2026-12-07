/** Creative project routes: projects, their tasks, submissions and the review of submissions. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  CreativeProjectInput,
  CreativeTaskInput,
  UpdateCreativeProject,
  UpdateCreativeTask,
  SubmitCreativeTask,
  ReviewCreativeSubmission,
  type CreativeProject,
  type CreativeProjectDetail,
  type CreativeTask,
  type CreativeSubmission,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { requireUnrestricted } from "../../policy/person-rights.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
import { requireCreativeAuthor } from "./artifact-access.js";
const Space = z.object({ id: z.uuid() });
const Project = Space.extend({ projectId: z.uuid() });
const Task = Project.extend({ taskId: z.uuid() });
const Submission = Task.extend({ submissionId: z.uuid() });
type ProjectRow = Omit<CreativeProject, "dueAt" | "createdAt"> & { dueAt: Date | null; createdAt: Date };
const projectJson = (p: ProjectRow): CreativeProject => ({
  ...p,
  dueAt: p.dueAt?.toISOString() ?? null,
  createdAt: p.createdAt.toISOString(),
});
async function loadProject(tx: Tx, id: string, projectId: string, write = false) {
  const space = await requireCreativeMember(tx, id, write, write);
  const [p] = await tx<
    ProjectRow[]
  >`select * from creative_projects where id=${projectId} and space_id=${id} ${write ? tx`for update` : tx``}`;
  if (!p) throw notFound("creative project");
  return { space, project: p };
}
/** A kit version of the room's organisation (tenant RLS hides any other). */
async function kitVersion(tx: Tx, versionId: string | null) {
  if (!versionId) return;
  const [v] = await tx`select id from material_kit_versions where id=${versionId}`;
  if (!v) throw notFound("kit");
}
async function reviewer(tx: Tx, id: string, memberId: string) {
  const [m] = await tx<
    { id: string }[]
  >`select id from creative_members where id=${memberId} and space_id=${id} and creative_reviewer_available(id)`;
  if (!m) throw new HttpError(409, "creative_reviewer_unavailable", "select an active room owner or trainer");
  return m.id;
}
async function projectDetail(tx: Tx, id: string, projectId: string): Promise<CreativeProjectDetail> {
  const { project } = await loadProject(tx, id, projectId);
  const tasks = await tx<(Omit<CreativeTask, "dueAt" | "createdAt"> & { dueAt: Date | null; createdAt: Date })[]>`
  select t.*,creative_member_name(t.reviewer_id) as reviewer_name,
   creative_reviewer_available(t.reviewer_id) as reviewer_available
  from creative_tasks t where project_id=${projectId} order by t.created_at,t.id limit 100
 `;
  const submissions = await tx<
    (Omit<CreativeSubmission, "submittedAt" | "dueAtSubmission"> & {
      submittedAt: Date;
      dueAtSubmission: Date | null;
    })[]
  >`
  select s.id,s.task_id,s.version_id,s.author_id,creative_member_name(s.author_id) as author_name,
   s.reviewer_id,creative_member_name(s.reviewer_id) as reviewer_name,s.reflection,s.status,s.feedback,s.revision,s.submitted_at,s.due_at_submission,
   coalesce(s.submitted_at>s.due_at_submission,false) as late,
   v.title as version_title,v.number as version_number,
   s.author_id=creative_current_member_id(${id}) as mine,
   coalesce(s.reviewer_id=creative_current_member_id(${id}) and creative_member_role(${id}) in ('owner','trainer')
    and creative_version_access(s.version_id,'comment') and s.status<>'withdrawn' and not ${project.archived},false) as can_review,
   coalesce(creative_version_access(s.version_id),false) as version_accessible
  from creative_submissions s join creative_tasks t on t.id=s.task_id
   left join creative_versions v on v.id=s.version_id
  where t.project_id=${projectId} order by s.submitted_at desc,s.id limit 200
 `;
  return {
    project: projectJson(project),
    tasks: tasks.map((t) => ({ ...t, dueAt: t.dueAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString() })),
    submissions: submissions.map((s) => ({
      ...s,
      submittedAt: s.submittedAt.toISOString(),
      dueAtSubmission: s.dueAtSubmission?.toISOString() ?? null,
    })),
  };
}
/** What the project route parts share: built once per registration in creativeProjectRoutes. */
type ProjectRoutes = { app: FastifyInstance; sql: Sql; auth: ReturnType<typeof authOptions> };

/** Signed-in accounts only, and no project is cached on the way. */
const authOptions = (app: FastifyInstance) => ({
  preHandler: [
    app.authenticateAccount,
    async (_r: FastifyRequest, p: FastifyReply) => {
      p.header("Cache-Control", "private, no-store");
    },
  ],
});

/** Registers the project routes of a space; the parts below share the options built here. */
export async function creativeProjectRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const auth = authOptions(app);
  const ctx: ProjectRoutes = { app, sql, auth };
  registerProjectRoutes(ctx);
  registerTaskRoutes(ctx);
  registerSubmitRoute(ctx);
  registerSubmissionRoutes(ctx);
}

/** A space's projects: listing, creating, reading and changing them. */
function registerProjectRoutes({ app, sql, auth }: ProjectRoutes) {
  app.get("/v1/creative/spaces/:id/projects", auth, async (req) => {
    const { id } = Space.parse(req.params),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await requireCreativeMember(tx, id);
      const rows = await tx<
        ProjectRow[]
      >`select * from creative_projects where space_id=${id} order by created_at desc,id limit 100`;
      return { projects: rows.map(projectJson) };
    });
  });
  app.post("/v1/creative/spaces/:id/projects", auth, async (req, reply) => {
    const { id } = Space.parse(req.params),
      body = parseBody(CreativeProjectInput, req.body),
      actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      const space = await requireCreativeMember(tx, id, true, true);
      await tx`select id from creative_spaces where id=${id} for update`;
      const [quota] = await tx<{ n: number }[]>`select count(*)::int as n from creative_projects where space_id=${id}`;
      if (quota!.n >= 100) throw new HttpError(409, "creative_limit", "at most 100 projects per room");
      await kitVersion(tx, body.kitVersionId);
      const [p] = await tx<
        { id: string }[]
      >`insert into creative_projects(space_id,title,briefing,due_at,work_mode,kit_version_id)
    values(${id},${body.title},${body.briefing},${body.dueAt},
     coalesce(${body.workMode ?? null},(select default_work_mode from creative_spaces where id=${id})),${body.kitVersionId}) returning id`;
      await creativeEvent(tx, actor, space, "project.created", p!.id);
      return projectDetail(tx, id, p!.id);
    });
    return reply.code(201).send(result);
  });
  app.get("/v1/creative/spaces/:id/projects/:projectId", auth, async (req) => {
    const { id, projectId } = Project.parse(req.params),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, (tx) => projectDetail(tx, id, projectId));
  });
  app.patch("/v1/creative/spaces/:id/projects/:projectId", auth, async (req) => {
    const { id, projectId } = Project.parse(req.params),
      body = parseBody(UpdateCreativeProject, req.body),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const { space, project } = await loadProject(tx, id, projectId, true);
      if (project.revision !== body.revision) throw new HttpError(409, "creative_conflict", "project has changed");
      await kitVersion(tx, body.kitVersionId ?? null);
      await tx`update creative_projects set title=${body.title},briefing=${body.briefing},due_at=${body.dueAt},archived=${body.archived},
    work_mode=coalesce(${body.workMode ?? null},work_mode),gallery_open=coalesce(${body.galleryOpen ?? null},gallery_open),kit_version_id=${body.kitVersionId === undefined ? tx`kit_version_id` : body.kitVersionId}
    where id=${projectId}`;
      await creativeEvent(tx, actor, space, "project.updated", projectId);
      return projectDetail(tx, id, projectId);
    });
  });
}

/** A project's tasks: adding and changing them. */
function registerTaskRoutes({ app, sql, auth }: ProjectRoutes) {
  app.post("/v1/creative/spaces/:id/projects/:projectId/tasks", auth, async (req, reply) => {
    const { id, projectId } = Project.parse(req.params),
      body = parseBody(CreativeTaskInput, req.body),
      actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      const { space, project } = await loadProject(tx, id, projectId, true);
      if (project.archived) throw new HttpError(409, "archived", "project is archived");
      await reviewer(tx, id, body.reviewerId);
      const [count] = await tx<
        { n: number }[]
      >`select count(*)::int as n from creative_tasks where project_id=${projectId}`;
      if (count!.n >= 100) throw new HttpError(409, "creative_limit", "at most 100 tasks per project");
      await tx`insert into creative_tasks(project_id,title,description,due_at,reviewer_id)
    values(${projectId},${body.title},${body.description},${body.dueAt},${body.reviewerId})`;
      await creativeEvent(tx, actor, space, "project.task", projectId);
      return projectDetail(tx, id, projectId);
    });
    return reply.code(201).send(result);
  });
  app.patch("/v1/creative/spaces/:id/projects/:projectId/tasks/:taskId", auth, async (req) => {
    const { id, projectId, taskId } = Task.parse(req.params),
      body = parseBody(UpdateCreativeTask, req.body),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${taskId},128))`;
      const { space, project } = await loadProject(tx, id, projectId, true);
      if (project.archived) throw new HttpError(409, "archived", "project is archived");
      await reviewer(tx, id, body.reviewerId);
      const [task] = await tx<
        { revision: number }[]
      >`select revision from creative_tasks where id=${taskId} and project_id=${projectId}`;
      if (!task) throw notFound("creative task");
      if (task.revision !== body.revision) throw new HttpError(409, "creative_conflict", "task has changed");
      await tx`update creative_tasks set title=${body.title},description=${body.description},due_at=${body.dueAt},
    reviewer_id=${body.reviewerId},closed=${body.closed} where id=${taskId}`;
      await creativeEvent(tx, actor, space, "project.task", taskId);
      return projectDetail(tx, id, projectId);
    });
  });
}

/** Handing in work for a task. */
function registerSubmitRoute({ app, sql, auth }: ProjectRoutes) {
  app.post("/v1/creative/spaces/:id/projects/:projectId/tasks/:taskId/submissions", auth, async (req, reply) => {
    // Course work is processing of the person's data: not while they restrict it (ADR 0297).
    await requireUnrestricted(sql, req.user, "coursework");
    const { id, projectId, taskId } = Task.parse(req.params),
      body = parseBody(SubmitCreativeTask, req.body),
      actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${taskId},128))`;
      const { space, memberId } = await requireCreativeAuthor(tx, id);
      const { project } = await loadProject(tx, id, projectId);
      const [task] = await tx<
        { reviewerId: string | null; closed: boolean }[]
      >`select reviewer_id,closed from creative_tasks where id=${taskId} and project_id=${projectId}`;
      if (!task) throw notFound("creative task");
      const [existing] = await tx<
        { versionId: string | null; reviewerId: string | null; reflection: string }[]
      >`select version_id,reviewer_id,reflection from creative_submissions
    where task_id=${taskId} and author_id=${memberId} and request_id=${body.requestId}`;
      if (existing) {
        if (
          existing.versionId !== body.versionId ||
          existing.reviewerId !== body.reviewerId ||
          existing.reflection !== body.reflection
        )
          throw new HttpError(409, "creative_conflict", "submission request was already used");
        return projectDetail(tx, id, projectId);
      }
      if (task.closed || project.archived) throw new HttpError(409, "archived", "task or project is closed");
      if (task.reviewerId !== body.reviewerId)
        throw new HttpError(409, "creative_reviewer_changed", "reviewer changed; confirm the current recipient");
      await reviewer(tx, id, body.reviewerId);
      const [version] = await tx<
        { id: string }[]
      >`select id from creative_versions where id=${body.versionId} and creative_version_space(id)=${id} and creative_version_owner(id)`;
      if (!version) throw forbidden();
      const [count] = await tx<
        { n: number }[]
      >`select count(*)::int as n from creative_submissions where task_id=${taskId} and author_id=${memberId}`;
      if (count!.n >= 20) throw new HttpError(409, "creative_limit", "at most 20 submissions per person and task");
      // Explicit consent grants the named reviewer this fixed version. It remains visible
      // and revocable in the ordinary version-sharing UI; no hidden submission permission.
      await tx`select version_id from creative_version_settings where version_id=${body.versionId} for update`;
      const [grant] = await tx<
        { derive: boolean }[]
      >`select derive from creative_version_grants where version_id=${body.versionId} and member_id=${body.reviewerId}`;
      await tx`delete from creative_version_grants where version_id=${body.versionId} and member_id=${body.reviewerId}`;
      await tx`insert into creative_version_grants(version_id,member_id,comment,derive,expires_at)
    values(${body.versionId},${body.reviewerId},true,${grant?.derive ?? false},null)`;
      await tx`update creative_version_settings set revision=revision where version_id=${body.versionId}`;
      await tx`insert into creative_submissions(task_id,author_id,reviewer_id,version_id,request_id,reflection)
    values(${taskId},${memberId},${body.reviewerId},${body.versionId},${body.requestId},${body.reflection})`;
      await creativeEvent(tx, actor, space, "project.submitted", taskId);
      return projectDetail(tx, id, projectId);
    });
    return reply.code(201).send(result);
  });
}

/** A submission after it is handed in: its review, and its withdrawal by the author. */
function registerSubmissionRoutes({ app, sql, auth }: ProjectRoutes) {
  app.patch(
    "/v1/creative/spaces/:id/projects/:projectId/tasks/:taskId/submissions/:submissionId",
    auth,
    async (req) => {
      const { id, projectId, taskId, submissionId } = Submission.parse(req.params),
        body = parseBody(ReviewCreativeSubmission, req.body),
        actor = await creativeActor(sql, req.user);
      return withCreative(sql, actor, async (tx) => {
        const { space, project } = await loadProject(tx, id, projectId);
        await requireCreativeMember(tx, id, true, true);
        if (project.archived) throw new HttpError(409, "archived", "project is archived");
        const [s] = await tx<
          { revision: number; status: string; versionId: string | null; reviewerId: string | null }[]
        >`
    select s.revision,s.status,s.version_id,s.reviewer_id from creative_submissions s join creative_tasks t on t.id=s.task_id
    where s.id=${submissionId} and s.task_id=${taskId} and t.project_id=${projectId}
   `;
        if (!s) throw notFound("creative submission");
        const [rights] = await tx<
          { mine: boolean; comment: boolean }[]
        >`select ${s.reviewerId}=creative_current_member_id(${id}) as mine,creative_version_access(${s.versionId},'comment') as comment`;
        if (!rights?.mine || !rights.comment) throw forbidden();
        if (s.status === "withdrawn") throw new HttpError(409, "creative_conflict", "submission was withdrawn");
        const updated = await tx`update creative_submissions set status=${body.decision},feedback=${body.feedback}
    where id=${submissionId} and revision=${body.revision} returning id`;
        if (!updated.length) throw new HttpError(409, "creative_conflict", "submission has changed");
        await creativeEvent(tx, actor, space, "project.reviewed", submissionId);
        return projectDetail(tx, id, projectId);
      });
    },
  );
  app.post(
    "/v1/creative/spaces/:id/projects/:projectId/tasks/:taskId/submissions/:submissionId/withdraw",
    auth,
    async (req) => {
      const { id, projectId, taskId, submissionId } = Submission.parse(req.params),
        { revision } = parseBody(z.object({ revision: z.number().int().positive() }), req.body),
        actor = await creativeActor(sql, req.user);
      return withCreative(sql, actor, async (tx) => {
        const { space, memberId } = await requireCreativeAuthor(tx, id);
        await loadProject(tx, id, projectId);
        const [s] = await tx<
          { authorId: string; revision: number }[]
        >`select s.author_id,s.revision from creative_submissions s join creative_tasks t on t.id=s.task_id
    where s.id=${submissionId} and s.task_id=${taskId} and t.project_id=${projectId}`;
        if (!s) throw notFound("creative submission");
        if (s.authorId !== memberId) throw forbidden();
        const updated =
          await tx`update creative_submissions set status='withdrawn' where id=${submissionId} and revision=${revision} returning id`;
        if (!updated.length) throw new HttpError(409, "creative_conflict", "submission has changed");
        await creativeEvent(tx, actor, space, "project.withdrawn", submissionId);
        return projectDetail(tx, id, projectId);
      });
    },
  );
}
