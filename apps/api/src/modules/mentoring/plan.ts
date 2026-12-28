/** A mentoring workspace's plan: tasks both people add and tick off, and the mentor's milestones. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateMentoringMilestoneRequest,
  CreateMentoringTaskRequest,
  UpdateMentoringMilestoneRequest,
  UpdateMentoringTaskRequest,
  topics,
  type MentoringEvent,
  type MentoringMilestone,
  type MentoringPlan,
  type MentoringTask,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { memberTodaySql } from "../../time/deadlines.js";
import { activeOnly, member, type Member } from "./access.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const TaskParams = z.object({ id: z.uuid(), taskId: z.uuid() });
const MilestoneParams = z.object({ id: z.uuid(), milestoneId: z.uuid() });
/** Enough for any mentoring; keeps a runaway client from filling the workspace. */
const MAX_TASKS = 500;
const MAX_MILESTONES = 50;

interface TaskRow {
  id: string;
  title: string;
  notes: string;
  assigneeId: string;
  milestoneId: string | null;
  dueOn: string | null;
  doneAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
  overdue: boolean;
}

const toTask = (t: TaskRow): MentoringTask => ({
  id: t.id,
  title: t.title,
  notes: t.notes,
  assigneeId: t.assigneeId,
  milestoneId: t.milestoneId,
  dueOn: t.dueOn,
  done: t.doneAt !== null,
  overdue: t.overdue,
  doneAt: t.doneAt?.toISOString() ?? null,
  createdBy: t.createdBy,
  createdAt: t.createdAt.toISOString(),
});

interface MilestoneRow {
  id: string;
  title: string;
  description: string;
  dueOn: string | null;
  position: number;
  completedAt: Date | null;
  progress: number;
}

const toMilestone = (m: MilestoneRow): MentoringMilestone => ({
  ...m,
  completedAt: m.completedAt?.toISOString() ?? null,
});

// Dates as plain calendar days, not midnight timestamps in some time zone. A task is overdue once its day has passed
// for the person it is for, in their zone (ADR 0535 W2, addendum Z6), whoever looks at it.
const TASK_SELECT = (tx: Tx) => tx`
  select id, title, notes, assignee_id, milestone_id, to_char(due_on, 'YYYY-MM-DD') as due_on, done_at, created_by, created_at,
    (done_at is null and due_on is not null and due_on < ${memberTodaySql(tx, tx`assignee_id`)}) as overdue
  from mentoring_tasks
`;

/** A workspace's whole plan: its milestones with their progress, and its tasks. */
export async function plan(tx: Tx, workspaceId: string): Promise<MentoringPlan> {
  const milestones = await tx<MilestoneRow[]>`
    select id, title, description, to_char(due_on, 'YYYY-MM-DD') as due_on, position, completed_at, mentoring_milestone_progress(id) as progress
    from mentoring_milestones where workspace_id = ${workspaceId} order by position, created_at
  `;
  const tasks = await tx<
    TaskRow[]
  >`${TASK_SELECT(tx)} where workspace_id = ${workspaceId} order by (done_at is not null), due_on nulls last, created_at`;
  return { milestones: milestones.map(toMilestone), tasks: tasks.map(toTask) };
}

/** What the mentoring plan route groups share, built once per registration. */
function mentoringPlanContext(app: FastifyInstance, { sql, hub }: { sql: Sql; hub: RealtimeHub }) {
  const authed = { preHandler: [app.authenticate] };
  const scoped = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const changed = (tenantId: string, w: Member) => {
    const event: MentoringEvent = { kind: "mentoring.plan", workspaceId: w.id };
    return Promise.all(
      [w.mentorId, w.menteeId].map((u) => hub.publish(topics.user(tenantId, u), event).catch(ignorePublishFailure)),
    );
  };
  const mentorOnly = (w: Member, userId: string) => {
    if (w.mentorId !== userId) throw forbidden();
  };
  const checkAssignee = (w: Member, assigneeId: string) => {
    if (assigneeId !== w.mentorId && assigneeId !== w.menteeId)
      throw new HttpError(400, "bad_assignee", "a task is for the mentor or the mentee");
  };
  const checkMilestone = async (tx: Tx, w: Member, milestoneId: string | null | undefined) => {
    if (!milestoneId) return;
    const [m] = await tx`select 1 from mentoring_milestones where id = ${milestoneId} and workspace_id = ${w.id}`;
    if (!m) throw notFound("milestone");
  };

  /** Runs a change of the plan and answers with the whole plan (it is small, and progress moves with it). */
  async function change(
    user: { tid: string; sub: string },
    id: string,
    fn: (tx: Tx, w: Member) => Promise<void>,
  ): Promise<MentoringPlan> {
    const { result, w } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      await fn(tx, w);
      await tx`update mentoring_workspaces set updated_at = now() where id = ${id}`;
      return { result: await plan(tx, id), w };
    });
    await changed(user.tid, w);
    return result;
  }

  return { sql, authed, scoped, mentorOnly, checkAssignee, checkMilestone, change };
}

type MentoringPlanContext = ReturnType<typeof mentoringPlanContext>;

/** The workspace's plan and its tasks. */
function registerTaskRoutes(app: FastifyInstance, shared: MentoringPlanContext): void {
  const { sql, authed, scoped, checkAssignee, checkMilestone, change } = shared;
  app.get("/v1/mentoring/workspaces/:id/plan", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      await member(tx, user.sub, id);
      return plan(tx, id);
    });
  });

  // ── Tasks ───────────────────────────────────────────────────────────────────

  app.post("/v1/mentoring/workspaces/:id/tasks", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateMentoringTaskRequest, req.body);
    const user = req.user;
    const result = await change(user, id, async (tx, w) => {
      checkAssignee(w, body.assigneeId);
      await checkMilestone(tx, w, body.milestoneId);
      const [{ n }] =
        (await tx`select count(*)::int as n from mentoring_tasks where workspace_id = ${id}`) as unknown as [
          { n: number },
        ];
      if (n >= MAX_TASKS) throw new HttpError(409, "too_many_tasks", `a workspace holds at most ${MAX_TASKS} tasks`);
      await tx`
        insert into mentoring_tasks (tenant_id, workspace_id, milestone_id, title, notes, assignee_id, due_on, created_by)
        values (${user.tid}, ${id}, ${body.milestoneId ?? null}, ${body.title}, ${body.notes}, ${body.assigneeId}, ${body.dueOn ?? null}, ${user.sub})
      `;
    });
    return reply.status(201).send(result);
  });

  app.patch("/v1/mentoring/workspaces/:id/tasks/:taskId", authed, async (req) => {
    const { id, taskId } = TaskParams.parse(req.params);
    const body = parseBody(UpdateMentoringTaskRequest, req.body);
    const user = req.user;
    return change(user, id, async (tx, w) => {
      const [t] = await tx`select 1 from mentoring_tasks where id = ${taskId} and workspace_id = ${id}`;
      if (!t) throw notFound("task");
      if (body.assigneeId) checkAssignee(w, body.assigneeId);
      await checkMilestone(tx, w, body.milestoneId);
      const set: Record<string, unknown> = { updatedAt: new Date() };
      if (body.title !== undefined) set.title = body.title;
      if (body.notes !== undefined) set.notes = body.notes;
      if (body.assigneeId !== undefined) set.assigneeId = body.assigneeId;
      if (body.milestoneId !== undefined) set.milestoneId = body.milestoneId;
      if (body.dueOn !== undefined) set.dueOn = body.dueOn;
      if (body.done !== undefined)
        Object.assign(set, body.done ? { doneAt: new Date(), doneBy: user.sub } : { doneAt: null, doneBy: null });
      await tx`update mentoring_tasks set ${tx(set)} where id = ${taskId}`;
    });
  });

  /** Whoever added a task, or the mentor, removes it. */
  app.delete("/v1/mentoring/workspaces/:id/tasks/:taskId", authed, async (req) => {
    const { id, taskId } = TaskParams.parse(req.params);
    const user = req.user;
    return change(user, id, async (tx, w) => {
      const [t] = await tx<
        { createdBy: string | null }[]
      >`select created_by from mentoring_tasks where id = ${taskId} and workspace_id = ${id}`;
      if (!t) throw notFound("task");
      if (t.createdBy !== user.sub && w.mentorId !== user.sub) throw forbidden();
      await tx`delete from mentoring_tasks where id = ${taskId}`;
    });
  });
}

/** The plan's milestones, which the mentor sets. */
function registerMilestoneRoutes(app: FastifyInstance, shared: MentoringPlanContext): void {
  const { authed, mentorOnly, change } = shared;
  // ── Milestones (the mentor) ─────────────────────────────────────────────────

  app.post("/v1/mentoring/workspaces/:id/milestones", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateMentoringMilestoneRequest, req.body);
    const user = req.user;
    const result = await change(user, id, async (tx, w) => {
      mentorOnly(w, user.sub);
      const [{ n, next }] = (await tx`
        select count(*)::int as n, coalesce(max(position) + 1, 0)::int as next from mentoring_milestones where workspace_id = ${id}
      `) as unknown as [{ n: number; next: number }];
      if (n >= MAX_MILESTONES)
        throw new HttpError(409, "too_many_milestones", `a workspace holds at most ${MAX_MILESTONES} milestones`);
      await tx`
        insert into mentoring_milestones (tenant_id, workspace_id, title, description, due_on, position, created_by)
        values (${user.tid}, ${id}, ${body.title}, ${body.description}, ${body.dueOn ?? null}, ${next}, ${user.sub})
      `;
    });
    return reply.status(201).send(result);
  });

  app.patch("/v1/mentoring/workspaces/:id/milestones/:milestoneId", authed, async (req) => {
    const { id, milestoneId } = MilestoneParams.parse(req.params);
    const body = parseBody(UpdateMentoringMilestoneRequest, req.body);
    const user = req.user;
    return change(user, id, async (tx, w) => {
      mentorOnly(w, user.sub);
      const [m] = await tx<
        { position: number }[]
      >`select position from mentoring_milestones where id = ${milestoneId} and workspace_id = ${id}`;
      if (!m) throw notFound("milestone");
      const set: Record<string, unknown> = { updatedAt: new Date() };
      if (body.title !== undefined) set.title = body.title;
      if (body.description !== undefined) set.description = body.description;
      if (body.dueOn !== undefined) set.dueOn = body.dueOn;
      if (body.done !== undefined) set.completedAt = body.done ? new Date() : null;
      await tx`update mentoring_milestones set ${tx(set)} where id = ${milestoneId}`;
      if (body.move) {
        const [neighbour] = await tx<{ id: string; position: number }[]>`
          select id, position from mentoring_milestones
          where workspace_id = ${id} and id <> ${milestoneId}
            and ${body.move < 0 ? tx`position <= ${m.position}` : tx`position >= ${m.position}`}
          order by position ${body.move < 0 ? tx`desc` : tx`asc`} limit 1
        `;
        if (neighbour) {
          // Swap places; equal positions (older data) are pulled apart on the way.
          const mine = neighbour.position === m.position ? m.position + body.move : neighbour.position;
          await tx`update mentoring_milestones set position = ${m.position} where id = ${neighbour.id}`;
          await tx`update mentoring_milestones set position = ${mine} where id = ${milestoneId}`;
        }
      }
    });
  });

  /** Its tasks stay, without a milestone. */
  app.delete("/v1/mentoring/workspaces/:id/milestones/:milestoneId", authed, async (req) => {
    const { id, milestoneId } = MilestoneParams.parse(req.params);
    const user = req.user;
    return change(user, id, async (tx, w) => {
      mentorOnly(w, user.sub);
      const rows = await tx`delete from mentoring_milestones where id = ${milestoneId} and workspace_id = ${id}`;
      if (!rows.count) throw notFound("milestone");
    });
  });
}

/**
 * Tasks and milestones of a mentoring workspace. Tasks: either of the two adds, edits and ticks
 * them off, for themselves or the other. Milestones: the mentor sets them; progress follows the
 * tasks, or the mentor marks one reached.
 */
export async function mentoringPlanRoutes(app: FastifyInstance, deps: { sql: Sql; hub: RealtimeHub }) {
  const shared = mentoringPlanContext(app, deps);
  registerTaskRoutes(app, shared);
  registerMilestoneRoutes(app, shared);
}
