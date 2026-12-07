import type { Tx } from "../../db/client.js";

/**
 * Whether the person teaches the class: a teacher in it, or who made it. Only
 * they set its lab tasks, see its learners' copies and hand-ins and grade
 * them; the "teach" right alone, held by every trainer of the organisation, is not enough. Anyone
 * else hears "not found", as for a class of another organisation.
 */
export async function teachesClass(tx: Tx, classId: string, userId: string): Promise<boolean> {
  const [row] = await tx<{ ok: boolean }[]>`
    select (c.created_by = ${userId} or exists (select 1 from class_members m where m.class_id = c.id and m.user_id = ${userId} and m.role = 'teacher')) as ok
    from classes c where c.id = ${classId} and c.archived_at is null`;
  return !!row?.ok;
}

/** Whether the person teaches the class of a lab task. */
export async function teachesTaskClass(tx: Tx, taskId: string, userId: string): Promise<boolean> {
  const [task] = await tx<{ classId: string }[]>`select class_id from lab_class_tasks where id = ${taskId}`;
  return !!task && (await teachesClass(tx, task.classId, userId));
}
