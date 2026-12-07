/** What the class route groups share: request shapes, date output, overdue, and completion per course and person. */
import { z } from "zod";
import type { Tx } from "../../db/client.js";

/** The `:id` a class or course route takes. */
export const IdParams = z.object({ id: z.uuid() });
/** A route's `:id` and a person's `:userId`. */
export const MemberParams = z.object({ id: z.uuid(), userId: z.uuid() });
/** A course's `:id` and one of its assigned classes' `:classId`. */
export const ClassParams = z.object({ id: z.uuid(), classId: z.uuid() });

/** A date as ISO text, or null. */
export const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

interface Progress {
  percent: number;
  completedAt: string | null;
  lastAt: Date | null;
}

/** Completion per (course, person): share of the course's items completed. */
export async function progressFor(tx: Tx, courseIds: string[], userIds: string[]): Promise<Map<string, Progress>> {
  const out = new Map<string, Progress>();
  if (!courseIds.length || !userIds.length) return out;
  // Per person who started: what counts for them (ADR 0559) – the main path and the ways that count at choices.
  const rows = await tx<
    { courseId: string; userId: string; total: number; done: number; completedAt: Date | null; lastAt: Date | null }[]
  >`
    select x.course_id, x.user_id, t.total, t.done, completed.at as completed_at, x.last_at
    from (
      -- every lesson: who started anywhere in the course, and when last; what counts is read below
      select m.course_id, p.user_id, max(p.updated_at) as last_at
      from lo_progress p join learning_objects lo on lo.id = p.learning_object_id join course_modules m on m.id = lo.module_id
      where m.course_id in ${tx(courseIds)} and p.user_id in ${tx(userIds)}
      group by m.course_id, p.user_id
    ) x
    cross join lateral course_counted_progress(x.course_id, x.user_id) t
    cross join lateral course_completed_at(x.course_id, x.user_id) as completed(at)
  `;
  for (const r of rows) {
    const total = r.total;
    const percent = total ? Math.min(100, Math.round((r.done * 100) / total)) : 0;
    out.set(`${r.courseId}:${r.userId}`, {
      percent,
      completedAt: total && r.done >= total ? iso(r.completedAt) : null,
      lastAt: r.lastAt,
    });
  }
  return out;
}

/** Whether an assignment is past its due date and not completed. */
export const overdue = (dueAt: Date | string | null, completedAt: string | null) =>
  dueAt !== null && completedAt === null && new Date(dueAt).getTime() < Date.now();
