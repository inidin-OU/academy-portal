import type { Sql } from "../db/client.js";

/**
 * The job waits for a person at a cost limit; `next`: what the call it didn't start would have cost
 * about; `course`: the course's budget was the limit (ADR 0410), not the job's own cap.
 */
export class AtCap extends Error {
  constructor(
    readonly next = 0,
    readonly course = false,
  ) {
    super("at the cost cap");
  }
}

/**
 * What a course may still spend (ADR 0410): its budget less what all its jobs spent; null without a
 * budget (only the jobs' own caps count then).
 */
export async function courseRoom(sql: Sql, topicId: string): Promise<number | null> {
  const [row] = await sql<{ budget: string | null; spent: string }[]>`
    select t.budget_eur as budget, coalesce((select sum(j.cost_eur) from kit_jobs j where j.topic_id = t.id), 0) as spent
    from kit_topics t where t.id = ${topicId}
  `;
  return row?.budget == null ? null : Number(row.budget) - Number(row.spent);
}

/**
 * A job stops before its next call (ADR 0411): its course was paused (it goes back in line and goes on
 * once resumed), or a person cancelled it (nothing more is done).
 */
export class Halted extends Error {
  constructor(readonly why: "paused" | "cancelled") {
    super(`halted: ${why}`);
  }
}

/** Before every paid call: is the job still wanted, is its course paused, and what may the course still spend. */
export async function courseGate(sql: Sql, topicId: string, jobId: string): Promise<{ room: number | null }> {
  const [row] = await sql<{ budget: string | null; spent: string; paused: boolean; status: string | null }[]>`
    select t.budget_eur as budget, coalesce((select sum(j.cost_eur) from kit_jobs j where j.topic_id = t.id), 0) as spent,
           t.paused_at is not null as paused, (select status from kit_jobs where id = ${jobId}) as status
    from kit_topics t where t.id = ${topicId}
  `;
  if (row?.status === "cancelled") throw new Halted("cancelled");
  if (row?.paused) throw new Halted("paused");
  return { room: row?.budget == null ? null : Number(row.budget) - Number(row.spent) };
}
