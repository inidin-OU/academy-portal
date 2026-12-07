import type { Tx } from "../db/client.js";

/** A person's progress in courses and the ways they chose at choices (ADR 0559), for their export. */
export async function progressOf(tx: Tx, userId: string) {
  return {
    progress: [
      ...(await tx`select learning_object_id, status, position_ms, completed_at, updated_at from lo_progress where user_id = ${userId}`),
    ],
    wayChoices: [...(await tx`select module_id, chosen_at from course_branch_choices where user_id = ${userId}`)],
    // Lessons of other courses learned through a course that links them (ADR 0559).
    linkedLessons: [
      ...(await tx`select learning_object_id, course_id, first_at from linked_lesson_progress where user_id = ${userId}`),
    ],
  };
}

/**
 * A person's started exam attempts, for their export (ADR 0564): when, until when, how they ended, with which course
 * version, and which questions were asked by id. The questions and their solutions are the organisation's exam, not
 * the person's data; the person's answers are in their attempts.
 */
export async function examSessionsOf(tx: Tx, userId: string) {
  return [
    ...(await tx`
      select id, learning_object_id, state, started_at, deadline_at, submitted_at, attempt_id, course_version_id,
        (select coalesce(jsonb_agg(q->>'id'), '[]'::jsonb) from jsonb_array_elements(questions) q) as question_ids,
        content_purged_at
      from quiz_sessions where user_id = ${userId} order by started_at`),
  ];
}

/** Deletes a person's progress in courses, and the ways they chose at choices with it (ADR 0559). */
export const progressAndChoices = (tx: Tx, userId: string) => tx`
  with w as (delete from course_branch_choices where user_id = ${userId}),
    l as (delete from linked_lesson_progress where user_id = ${userId})
  delete from lo_progress where user_id = ${userId}`;
