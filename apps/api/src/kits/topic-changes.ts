import type { Sql } from "../db/client.js";
import { HttpError, notFound } from "../errors.js";
import { projectView } from "./store.js";

/**
 * Changes of a topic kit that move the topic's revision on (ADR 0530 part 3): an agent that read the
 * topic before one of them is refused (`kit_changed`) and reads again.
 */

/** Archived (ADR 0226): out of the studio's list, everything in it kept; brought back as it was. */
export async function archiveTopic(sql: Sql, id: string, archived: boolean): Promise<void> {
  const [row] =
    await sql`update kit_topics set archived_at = case when ${archived} then coalesce(archived_at, now()) end, updated_at = now() where id = ${id} returning id`;
  if (!row) throw notFound("topic");
}

export async function deleteModule(sql: Sql, topicId: string, key: string): Promise<void> {
  const [m] = await sql`with m as (delete from kit_modules where topic_id = ${topicId} and key = ${key} returning id)
    update kit_topics set updated_at = now() where id = ${topicId} and exists (select 1 from m) returning id`;
  if (!m) throw notFound("module");
}

/** A reviewer approves a template only without gaps (tests for every milestone, by another provider than the code). */
export async function approveProject(sql: Sql, topicId: string, key: string, by: string | null): Promise<void> {
  const view = await projectView(sql, topicId, key);
  if (view.status === "approved") throw new HttpError(409, "kit_project_approved", "the template is approved already");
  if (view.gaps.length > 0)
    throw new HttpError(409, "kit_project_gaps", `not ready: ${view.gaps.join(", ")}`, { gaps: view.gaps });
  await sql`with p as (update kit_projects set status = 'approved', approved_by = ${by}, approved_at = now() where id = ${view.id})
    update kit_topics set updated_at = now() where id = ${topicId}`;
}
