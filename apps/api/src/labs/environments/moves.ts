import { z } from "zod";
import type { Sql, Tx } from "../../db/client.js";
import { recordAccountNotification, recordNotification } from "../../modules/notifications/notify.js";
import { PROJECT_HOLDS, TASK_RUNS } from "../in-use.js";

/**
 * Moving courses to their environment's newest version (ADR 0517). Courses keep the version they took;
 * they move only (a) at a project's next session once it holds its version no longer (a project without a
 * class task after 90 days, plan E6; a task's copy once the task has ended), and (b) when the operator moves
 * every running course on purpose, for a security fix (the console's button, a platform job). The newest
 * version counts only once its image is built. A project of a platform account (no organisation) is told
 * through the account's own notifications (ADR 0536).
 */

/** The personal academy (ADR 0127), where a platform account's notifications are kept (ADR 0536). */
type Academy = () => Promise<{ tenantId: string }>;

/** The newest version of each environment whose image is built (SQL, columns environment_id and id). */
const NEWEST_BUILT = `
  select distinct on (v.environment_id) v.environment_id, v.id
  from lab_environment_versions v join lab_environment_images i on i.hash = v.hash and i.status = 'ready'
  order by v.environment_id, v.version desc`;

/**
 * At a project's session start: if it holds its version no longer, it moves to the newest one built, and
 * its owner (a person in an organisation, or a platform account) finds a notification. Null when it stays.
 */
export async function moveProjectIfDue(
  tx: Tx,
  projectId: string,
  academy: Academy,
): Promise<{ versionId: string } | null> {
  const [moved] = await tx<
    { versionId: string; tenantId: string | null; ownerId: string | null; accountId: string | null; title: string }[]
  >`
    with due as (
      select p.id, v.environment_id from lab_projects p
      join lab_environment_versions v on v.id = p.environment_version_id
      left join lab_class_tasks t on t.id = p.task_id
      where p.id = ${projectId} and not ${tx.unsafe(PROJECT_HOLDS)}
    )
    update lab_projects p set environment_version_id = n.id, environment_pinned_at = now()
    from due join (${tx.unsafe(NEWEST_BUILT)}) n on n.environment_id = due.environment_id
    where p.id = due.id and p.environment_version_id <> n.id
    returning n.id as version_id, p.tenant_id, p.owner_id, p.account_id, p.title`;
  if (!moved) return null;
  await tellOwner(tx, academy, { id: projectId, ...moved });
  return { versionId: moved.versionId };
}

/** A moved project's owner finds a notification: a person in an organisation, or a platform account (ADR 0536). */
async function tellOwner(
  tx: Tx,
  academy: Academy,
  p: { id: string; tenantId: string | null; ownerId: string | null; accountId: string | null; title: string },
): Promise<void> {
  const entry = {
    kind: "lab_environment_moved" as const,
    data: { verdict: null, title: p.title, courseTitle: null, path: `/lab/${p.id}` },
  };
  if (p.tenantId && p.ownerId) await recordNotification(tx, { ...entry, tenantId: p.tenantId, userId: p.ownerId });
  else if (p.accountId) await recordAccountNotification(tx, academy, p.accountId, entry);
}

/** A class task that runs on an older version of its environment than the newest built. */
export interface BehindTask {
  taskId: string;
  title: string;
  className: string;
  organisation: string;
  /** The learners' copies of it that move with it. */
  copies: number;
}

export interface CoursesBehind {
  tasks: BehindTask[];
  /** Projects without a class task that hold an older version. */
  projects: number;
}

/** Running class tasks behind (SQL over lab_class_tasks t, with n the newest built of its environment). */
const TASKS_BEHIND = `
  from lab_class_tasks t
  join classes c on c.id = t.class_id
  join tenants o on o.id = t.tenant_id
  join lab_environment_versions v on v.id = t.environment_version_id
  join (${NEWEST_BUILT}) n on n.environment_id = v.environment_id
  where ${TASK_RUNS} and t.environment_version_id <> n.id`;

/** Projects without a task that still hold an older version (SQL over lab_projects p). */
const PROJECTS_BEHIND = `
  from lab_projects p
  left join lab_class_tasks t on t.id = p.task_id
  join lab_environment_versions v on v.id = p.environment_version_id
  join (${NEWEST_BUILT}) n on n.environment_id = v.environment_id
  where p.task_id is null and ${PROJECT_HOLDS} and p.environment_version_id <> n.id`;

/** What moving every running course would move: for the console's preview before its button. */
export async function coursesBehind(sql: Sql, limit = 500): Promise<CoursesBehind> {
  const tasks = await sql<BehindTask[]>`
    select t.id as task_id, t.title, c.name as class_name, o.name as organisation,
      (select count(*)::int from lab_projects p where p.task_id = t.id and p.trashed_at is null) as copies
    ${sql.unsafe(TASKS_BEHIND)}
    order by o.name, c.name, t.title
    limit ${limit}`;
  return { tasks: [...tasks], projects: await countProjectsBehind(sql) };
}

async function countProjectsBehind(sql: Sql | Tx): Promise<number> {
  const [row] = await sql<{ n: number }[]>`select count(*)::int as n ${sql.unsafe(PROJECTS_BEHIND)}`;
  return row?.n ?? 0;
}

/**
 * Moves every running course to its environment's newest built version, on purpose (a security fix): the
 * running class tasks with their learners' copies, and the projects without a task. The trainers of each
 * class moved and the owners of the projects moved find a notification.
 */
export async function moveCourses(
  sql: Sql,
  academy: Academy,
): Promise<{ tasks: number; copies: number; projects: number }> {
  return sql.begin(async (tx) => {
    const tasks = await tx<{ id: string; tenantId: string; classId: string; title: string; to: string }[]>`
      update lab_class_tasks t set environment_version_id = b.to_id, updated_at = now()
      from (select t.id, n.id as to_id ${tx.unsafe(TASKS_BEHIND)}) b
      where t.id = b.id
      returning t.id, t.tenant_id, t.class_id, t.title, b.to_id as to`;
    const copies = tasks.length
      ? await tx`
          update lab_projects p set environment_version_id = m.to_id, environment_pinned_at = now()
          from jsonb_to_recordset(${JSON.stringify(tasks.map((t) => ({ id: t.id, to_id: t.to })))}::text::jsonb)
            as m(id uuid, to_id uuid)
          where p.task_id = m.id and p.trashed_at is null and p.environment_version_id is distinct from m.to_id
          returning p.id`
      : [];
    const projects = await tx<
      { id: string; tenantId: string | null; ownerId: string | null; accountId: string | null; title: string }[]
    >`
      update lab_projects p set environment_version_id = b.to_id, environment_pinned_at = now()
      from (select p.id, n.id as to_id ${tx.unsafe(PROJECTS_BEHIND)}) b
      where p.id = b.id
      returning p.id, p.tenant_id, p.owner_id, p.account_id, p.title`;
    for (const task of tasks) {
      const trainers = await tx<{ userId: string }[]>`
        select user_id from class_members where class_id = ${task.classId} and role = 'teacher'`;
      for (const t of trainers)
        await recordNotification(tx, {
          tenantId: task.tenantId,
          userId: t.userId,
          kind: "lab_environment_moved",
          data: { verdict: null, title: task.title, courseTitle: null, path: `/lab/tasks/${task.id}` },
        });
    }
    for (const p of projects) await tellOwner(tx as Tx, academy, p);
    return { tasks: tasks.length, copies: copies.length, projects: projects.length };
  });
}

/** The platform job `lab_courses_behind` (docs/platform-jobs.md): the console's preview. */
export async function coursesBehindJob(sql: Sql, payload: unknown): Promise<Record<string, unknown>> {
  z.object({}).strict().parse(payload);
  return { ...(await coursesBehind(sql)) };
}

/** The platform job `lab_courses_move`: moves every running course on purpose, with the operator's reason. */
export async function moveCoursesJob(
  sql: Sql,
  payload: unknown,
  log: { platform(action: string, target: string, details?: Record<string, unknown>): Promise<void> },
  academy: Academy,
): Promise<Record<string, unknown>> {
  const { reason } = z
    .object({ reason: z.string().trim().min(1).max(500) })
    .strict()
    .parse(payload);
  const moved = await moveCourses(sql, academy);
  await log.platform("lab_courses_moved", "lab_environments", { ...moved, reason });
  return moved;
}
