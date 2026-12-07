import { z } from "zod";
import { labPlaythroughKinds, type StartLabPlaythroughRequest } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";

/**
 * Queues a play-through of a lab project in an environment with milestones (ADR 0192), from a
 * platform job (ADR 0262). The run copies the project and runs its session as the project's owner,
 * since the admin console's staff have no portal account.
 */
export async function queuePlaythrough(sql: Sql, body: z.output<typeof StartLabPlaythroughRequest>): Promise<string> {
  const [project] = await sql<{ accountId: string; environmentVersionId: string | null; milestones: number }[]>`
    select p.account_id, p.environment_version_id, (select count(*) from lab_project_milestones m where m.project_id = p.id)::int as milestones
    from lab_projects p where p.id = ${body.projectId} and p.account_id is not null and p.trashed_at is null
  `;
  if (!project) throw notFound("lab project");
  if (!project.environmentVersionId)
    throw new HttpError(409, "lab_no_environment", "play-throughs are for projects in a lab environment");
  if (!project.milestones)
    throw new HttpError(409, "lab_no_milestones", "the project has no milestones to play through");
  const [busy] =
    await sql`select 1 from lab_playthroughs where project_id = ${body.projectId} and status in ('queued', 'running', 'waiting')`;
  if (busy) throw new HttpError(409, "lab_playthrough_running", "a play-through of this project is not finished yet");
  const [row] = await sql<{ id: string }[]>`
    insert into lab_playthroughs (project_id, kind, attempts, cost_cap_eur, created_by)
    values (${body.projectId}, ${body.kind}, ${body.attempts}, ${body.costCap}, ${project.accountId}) returning id
  `;
  return row!.id;
}

/** The platform job `playthrough_start` (docs/platform-jobs.md): queues the run and notes it in the platform's audit trail. */
export async function playthroughStartJob(
  sql: Sql,
  payload: unknown,
  log: { platform(action: string, target: string, details?: Record<string, unknown>): Promise<void> },
): Promise<{ playthroughId: string }> {
  const body = z
    .object({
      projectId: z.uuid(),
      kind: z.enum(labPlaythroughKinds),
      attempts: z.number().int().min(1).max(5).default(3),
      costCap: z.number().min(0).max(20).default(0),
    })
    .strict()
    .parse(payload);
  const playthroughId = await queuePlaythrough(sql, body);
  await log.platform("lab_playthrough_started", `lab_playthrough:${playthroughId}`, {
    project: body.projectId,
    kind: body.kind,
  });
  return { playthroughId };
}
