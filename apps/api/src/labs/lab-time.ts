import type { LabTimeView } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";

/**
 * Lab time (ADR 0215): how long a learner's sessions may run. The extended lab belongs to courses
 * and classes; organisations have their own nodes and no hours from the platform, but a class's
 * trainers may give each participant hours for its lab tasks. A learner's project of a course has
 * the time its milestones are planned to take, with a buffer on top.
 */

/** On top of a course's planned lab time. */
export const LAB_TIME_BUFFER_MINUTES = 30;
/** A course project whose milestones plan no time has this much, before the buffer. */
export const LAB_COURSE_DEFAULT_MINUTES = 120;

/** Minutes the sessions of these projects ran, from ready to stopped (or now). */
async function sessionMinutes(sql: Sql | Tx, projectIds: string[]): Promise<number> {
  if (projectIds.length === 0) return 0;
  const [r] = await sql<{ m: number }[]>`
    select coalesce(sum(extract(epoch from coalesce(stopped_at, now()) - ready_at) / 60), 0)::float8 as m
    from lab_sessions where project_id in ${sql(projectIds)} and ready_at is not null
  `;
  return Math.max(0, r?.m ?? 0);
}

/** A project's lab time: none allowed means no limit. */
export async function labTimeOf(sql: Sql | Tx, projectId: string): Promise<LabTimeView> {
  const [p] = await sql<
    {
      courseId: string | null;
      accountId: string | null;
      ownerId: string | null;
      classId: string | null;
      hours: string | null;
    }[]
  >`
    select p.course_id, p.account_id, p.owner_id, t.class_id, c.lab_hours_per_learner as hours
    from lab_projects p
    left join lab_class_tasks t on t.id = p.task_id
    left join classes c on c.id = t.class_id
    where p.id = ${projectId}
  `;
  if (!p) return { allowedMinutes: null, usedMinutes: 0, source: null };
  // A class's lab tasks: the hours its trainers give each participant, over all of their copies.
  if (p.classId && p.hours !== null && p.ownerId) {
    const copies = await sql<{ id: string }[]>`
      select id from lab_projects where owner_id = ${p.ownerId} and task_id in (select id from lab_class_tasks where class_id = ${p.classId})
    `;
    return {
      allowedMinutes: Math.round(Number(p.hours) * 60),
      usedMinutes: Math.floor(
        await sessionMinutes(
          sql,
          copies.map((c) => c.id),
        ),
      ),
      source: "class",
    };
  }
  // A free or Pro learner's project of a course: what the course plans, and the buffer.
  if (p.courseId && p.accountId) {
    const [plan] = await sql<
      { m: number }[]
    >`select coalesce(sum(minutes), 0)::int as m from lab_project_milestones where project_id = ${projectId}`;
    const planned = plan?.m || LAB_COURSE_DEFAULT_MINUTES;
    return {
      allowedMinutes: planned + LAB_TIME_BUFFER_MINUTES,
      usedMinutes: Math.floor(await sessionMinutes(sql, [projectId])),
      source: "course",
    };
  }
  return { allowedMinutes: null, usedMinutes: 0, source: null };
}

/** Whether the project's lab time is used up. */
export const timeUsedUp = (t: LabTimeView) => t.allowedMinutes !== null && t.usedMinutes >= t.allowedMinutes;
