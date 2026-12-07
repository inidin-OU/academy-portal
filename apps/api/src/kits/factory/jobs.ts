/** The factory's jobs as people and the API see them: start, view, resume, retry, approve, send back, cancel. */
import {
  type KitCheckKind,
  type KitJobView,
  type KitPlanCheckEvent,
  type StartKitJobRequest,
  type StartKitJobsRequest,
  StartKitPathRequest,
  type StartKitPlanRequest,
} from "@academy/contracts";
import { z } from "zod";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { notifyOrder } from "../order.js";
import { topicView } from "../store.js";
import type { BlockPart } from "../writer-body.js";
import { type JobRow, type JobState, MAX_ATTEMPTS, type Stage, STUCK_AFTER } from "./types.js";

// ── The jobs ──

export async function startKitJob(
  sql: Sql,
  topicId: string,
  blockKey: string,
  body: z.output<typeof StartKitJobRequest>,
  by: string | null,
): Promise<string> {
  const [block] = await sql<
    { id: string }[]
  >`select id from kit_blocks where topic_id = ${topicId} and key = ${blockKey}`;
  if (!block) throw notFound("block");
  if (body.kind === "check") {
    if (!body.versionId) throw new HttpError(400, "validation_failed", "versionId: the draft to check");
    const [v] = await sql<
      { status: string }[]
    >`select status from kit_block_versions where id = ${body.versionId} and block_id = ${block.id}`;
    if (!v) throw notFound("block version");
    if (v.status !== "draft")
      throw new HttpError(409, "kit_version_fixed", `the version is ${v.status}: only drafts are checked`);
  }
  const [busy] =
    await sql`select 1 from kit_jobs where block_id = ${block.id} and status in ('queued', 'running', 'waiting')`;
  if (busy) throw new HttpError(409, "kit_job_running", "a job for this block is running already");
  const state: JobState = { sourceUrls: body.sourceUrls, notes: body.notes };
  const [job] = await sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, block_id, version_id, kind, stage, state, cost_cap_eur, stepwise, created_by)
    values (${topicId}, ${block.id}, ${body.versionId ?? null}, ${body.kind}, 'sources', ${sql.json(state as never)}, ${body.costCap}, ${body.stepwise}, ${by})
    returning id
  `;
  return job!.id;
}

/**
 * The next step for many blocks at once (ADR 0226): writes every block without a version, or checks
 * every block whose newest draft has gaps a check can close. Blocks a job works on are left out.
 */
export async function startKitJobs(
  sql: Sql,
  topicId: string,
  body: z.output<typeof StartKitJobsRequest>,
  by: string | null,
): Promise<{ started: string[]; skipped: string[] }> {
  const topic = await topicView(sql, topicId);
  const due = topic.blockList.filter((b) =>
    body.kind === "write"
      ? b.versions.length === 0
      : b.versions[0]?.status === "draft" && b.versions[0].gaps.some((g) => g !== "based_on_not_approved"),
  );
  const started: string[] = [];
  const skipped: string[] = [];
  for (const b of due) {
    try {
      const versionId = body.kind === "check" ? b.versions[0]!.id : undefined;
      await startKitJob(
        sql,
        topicId,
        b.key,
        { kind: body.kind, versionId, sourceUrls: [], notes: "", costCap: body.costCap, stepwise: body.stepwise },
        by,
      );
      started.push(b.key);
    } catch (err) {
      if (!(err instanceof HttpError) || err.statusCode !== 409) throw err;
      skipped.push(b.key);
    }
  }
  return { started, skipped };
}

interface JobViewRow extends Omit<JobRow, "state"> {
  projectKey: string | null;
  waitReason: KitJobView["waitReason"];
  runAfter: Date;
  updatedAt: Date;
  locked: boolean;
  stuck: boolean;
  output: KitJobView["output"];
  models: KitJobView["models"];
  log: KitJobView["log"];
  checks: KitJobView["checks"] | null;
  checkLog: Record<string, KitPlanCheckEvent[]> | null;
  brief: Omit<NonNullable<KitJobView["brief"]>, "notes"> | null;
  notes: string | null;
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

const jobView = (j: JobViewRow): KitJobView => ({
  id: j.id,
  topicId: j.topicId,
  blockKey: j.blockKey,
  projectKey: j.projectKey,
  versionId: j.versionId,
  kind: j.kind,
  status: j.status,
  stepwise: j.stepwise,
  waitReason: j.status === "waiting" ? j.waitReason : null,
  output: j.status === "waiting" && j.waitReason === "step" ? j.output : null,
  stage: j.stage,
  error: j.error,
  attempts: j.attempts,
  maxAttempts: MAX_ATTEMPTS,
  retryAt: (j.status === "running" || j.status === "queued") && j.error && !j.locked ? j.runAfter.toISOString() : null,
  stuck: j.stuck,
  updatedAt: j.updatedAt.toISOString(),
  costEur: Number(j.costEur),
  costCap: Number(j.costCapEur),
  models: j.models,
  log: j.log,
  checks:
    j.kind === "plan"
      ? (j.checks ?? []).map(({ hash: _, ...c }) => ({ ...c, history: j.checkLog?.[c.key] ?? [] }))
      : [],
  brief: j.kind === "plan" && j.brief ? { ...j.brief, notes: j.notes ?? "" } : null,
  createdAt: j.createdAt.toISOString(),
  finishedAt: j.finishedAt?.toISOString() ?? null,
});

async function jobRows(sql: Sql, where: { id: string } | { topicId: string }): Promise<JobViewRow[]> {
  return sql<JobViewRow[]>`
    select j.id, j.topic_id, j.block_id, b.key as block_key, j.state->'path'->>'projectKey' as project_key, j.version_id, j.kind, j.status, j.stage, j.stepwise, j.wait_reason, j.output,
           j.cost_eur, j.cost_cap_eur, j.attempts, j.models, j.log, j.state->'checks' as checks, j.state->'checkLog' as check_log, j.state->'brief' as brief, j.state->>'notes' as notes, j.error, j.created_at, j.finished_at, j.run_after, j.updated_at,
           coalesce(j.locked_until > now(), false) as locked,
           -- Hanging: due for long, and no worker at work on any job (one that is waits its turn).
           (j.status in ('queued', 'running') and coalesce(j.locked_until <= now(), true) and j.run_after < now() - ${STUCK_AFTER}::interval
             and not exists (select 1 from kit_jobs w where w.locked_until > now())) as stuck
    from kit_jobs j left join kit_blocks b on b.id = j.block_id
    where ${"id" in where ? sql`j.id = ${where.id}` : sql`j.topic_id = ${where.topicId}`}
    order by j.created_at desc
    limit 100
  `;
}

export async function kitJob(sql: Sql, id: string): Promise<KitJobView> {
  const [j] = await jobRows(sql, { id });
  if (!j) throw notFound("factory job");
  return jobView(j);
}

export async function kitJobs(sql: Sql, topicId: string): Promise<KitJobView[]> {
  return (await jobRows(sql, { topicId })).map(jobView);
}

/** A job waiting at its cap goes on with a higher one. */
export async function resumeKitJob(sql: Sql, id: string, costCap: number): Promise<void> {
  const job = await kitJob(sql, id);
  if (job.status !== "waiting") throw new HttpError(409, "kit_job_not_waiting", `the job is ${job.status}`);
  if (job.waitReason === "step")
    throw new HttpError(409, "kit_job_at_step", "the job waits at a step: approve it or send it back");
  if (costCap <= job.costEur)
    throw new HttpError(400, "validation_failed", `costCap: above what it spent (${job.costEur.toFixed(2)} €)`);
  await sql`update kit_jobs set status = 'queued', wait_reason = null, cost_cap_eur = ${costCap}, run_after = now(), updated_at = now() where id = ${id} and status = 'waiting'`;
}

/** The order of a design's steps; a person can start one again from any step it reached. */
const PLAN_ORDER = ["understand", "objectives", "structure", "didactics", "critique", "revise", "apply", "finish"];

/**
 * A job that failed, hangs, waits for its next attempt or was cancelled runs its step again now,
 * with fresh attempts. A design can also go back to an earlier step it reached; what the steps
 * before made stays, the later ones are made anew.
 */
export async function retryKitJob(sql: Sql, id: string, stage?: string): Promise<{ stage: string | null }> {
  const job = await kitJob(sql, id);
  assertRetryable(job, stage);
  const [busy] =
    job.kind === "plan"
      ? await sql`select 1 from kit_jobs where topic_id = ${job.topicId} and kind = 'plan' and status in ('queued', 'running', 'waiting') and id <> ${id}`
      : await sql`select 1 from kit_jobs j join kit_blocks b on b.id = j.block_id where j.topic_id = ${job.topicId} and b.key = ${job.blockKey} and j.status in ('queued', 'running', 'waiting') and j.id <> ${id}`;
  if (busy) throw new HttpError(409, "kit_job_running", "another job for this works already");
  // Going back to a step plans it anew: it makes its piece again and its checks count their revisions anew (ADR 0224);
  // running a step again keeps what it finished.
  const [row] = await sql<{ stage: string | null }[]>`
    update kit_jobs set status = 'queued', stage = coalesce(${stage ?? null}, stage), attempts = 0,
      state = case when ${stage ?? null}::text is null then state
        else jsonb_set(state - 'review' - 'revision' - 'revisions', '{redo}', jsonb_build_object('stage', ${stage ?? null}::text, 'fresh', true)) end,
      error = null, wait_reason = null, output = null,
      locked_until = null, run_after = now(), finished_at = null, updated_at = now(),
      log = case when jsonb_array_length(log) >= 100 then log else log || ${sql.json([{ at: new Date().toISOString(), stage: stage ?? job.stage ?? "", note: "started again by a person" }] as never)}::jsonb end
    where id = ${id}
    returning stage
  `;
  return { stage: row?.stage ?? null };
}

/** Whether the job may run again now, and (a design) go back to the step asked for. */
function assertRetryable(job: KitJobView, stage: string | undefined): void {
  // A job waiting at a step may also go back to an earlier one, e.g. when a person plans a design anew instead of deciding (ADR 0221).
  const atStep = job.status === "waiting" && job.waitReason === "step" && Boolean(stage);
  const idle =
    atStep ||
    job.status === "failed" ||
    job.status === "cancelled" ||
    ((job.status === "queued" || job.status === "running") && (job.stuck || job.retryAt !== null));
  if (!idle)
    throw new HttpError(
      409,
      "kit_job_not_retryable",
      `the job is ${job.status}${job.status === "running" ? " and works on its step" : ""}`,
    );
  if (stage) {
    if (job.kind !== "plan")
      throw new HttpError(400, "validation_failed", "stage: only a design goes back to an earlier step");
    const now = PLAN_ORDER.indexOf(job.stage ?? "finish");
    if (PLAN_ORDER.indexOf(stage) > (now < 0 ? PLAN_ORDER.length : now))
      throw new HttpError(409, "kit_job_step_not_reached", `the design has not reached ${stage} yet`);
  }
}

/** Where a step that is sent back goes: writing and planning steps again, a block's checks to a repair. */
/** The checks a repair may leave alone (ADR 0505 part 4): what each reads, and the stage after it. */
export const CARRIED: Partial<Record<Stage, { kind: KitCheckKind; reads: BlockPart[]; after: Stage | null }>> = {
  run: { kind: "execution", reads: ["examples", "exercises"], after: "review" },
  claims: { kind: "claims", reads: ["claims"], after: "security" },
  security: { kind: "security", reads: ["examples", "exercises", "claims"], after: null },
};

export const RETURN_TO: Record<Stage, Stage> = {
  verify: "verify",
  scout: "scout",
  collect: "collect",
  blocks: "blocks",
  texts: "texts",
  sources: "sources",
  checklist: "checklist",
  write: "write",
  units: "repair",
  repair: "repair",
  originality: "repair",
  run: "repair",
  review: "repair",
  claims: "repair",
  security: "repair",
  understand: "understand",
  objectives: "objectives",
  structure: "structure",
  didactics: "didactics",
  critique: "revise",
  revise: "revise",
  apply: "revise",
  brief: "brief",
  spec: "spec",
  milestones: "milestones",
  lessons: "lessons",
  tests: "tests",
  design: "design",
  writing: "writing",
  compose: "compose",
};

async function atStep(sql: Sql, id: string): Promise<{ job: KitJobView; state: JobState }> {
  const job = await kitJob(sql, id);
  if (job.status !== "waiting" || job.waitReason !== "step" || !job.output) {
    throw new HttpError(
      409,
      "kit_job_not_at_step",
      `the job is ${job.status}${job.waitReason ? ` (${job.waitReason})` : ""}, not at a step`,
    );
  }
  const [row] = await sql<{ state: JobState }[]>`select state from kit_jobs where id = ${id}`;
  return { job, state: row!.state };
}

/** The step is right: the job goes on with the next one. */
export async function approveKitStep(sql: Sql, id: string): Promise<void> {
  const { job } = await atStep(sql, id);
  const decision = (job.output?.data as { decision?: { structural: string[] } } | undefined)?.decision;
  if (decision?.structural.length) {
    throw new HttpError(
      409,
      "kit_plan_invalid",
      `the design can't go into the kit as it is: ${decision.structural.slice(0, 3).join("; ")}. Send it back or plan it anew`,
    );
  }
  await sql`update kit_jobs set status = 'queued', wait_reason = null, output = null, run_after = now(), updated_at = now() where id = ${id} and status = 'waiting'`;
}

/**
 * The step goes back with what to change: a writing or planning step runs again with the person's
 * words; a block's check sends them to a repair of the block.
 */
export async function returnKitStep(sql: Sql, id: string, feedback: string): Promise<void> {
  const { job, state } = await atStep(sql, id);
  const output = job.output!;
  const next: JobState = { ...state, feedback };
  if (output.returnTo === "repair")
    next.fix = { from: output.stage as Stage, findings: [`A person reviewing this step: ${feedback}`] };
  await sql`
    update kit_jobs set status = 'queued', wait_reason = null, output = null, stage = ${output.returnTo}, state = ${sql.json(next as never)}, run_after = now(), updated_at = now()
    where id = ${id} and status = 'waiting'
  `;
}

/** A plan job on a topic (ADR 0185): objectives, structure, didactics, critique, then into the kit. */
export async function startKitPlan(
  sql: Sql,
  topicId: string,
  body: z.output<typeof StartKitPlanRequest>,
  by: string | null,
): Promise<string> {
  const [topic] = await sql`select 1 from kit_topics where id = ${topicId}`;
  if (!topic) throw notFound("topic");
  const [busy] =
    await sql`select 1 from kit_jobs where topic_id = ${topicId} and kind = 'plan' and status in ('queued', 'running', 'waiting')`;
  if (busy) throw new HttpError(409, "kit_job_running", "a plan for this topic is running already");
  const state: JobState = {
    notes: body.notes,
    brief: { goal: body.goal, audience: body.audience, targetLevel: body.targetLevel, hours: body.hours },
  };
  const [job] = await sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, created_by)
    values (${topicId}, 'plan', 'understand', ${sql.json(state as never)}, ${body.costCap}, ${body.stepwise}, ${by})
    returning id
  `;
  return job!.id;
}

/** A path job for a project of a topic (ADR 0196): brief, specification, milestones, lessons, tests, then into the kit. */
export async function startKitPath(
  sql: Sql,
  topicId: string,
  body: z.output<typeof StartKitPathRequest>,
  by: string | null,
): Promise<string> {
  const [topic] = await sql`select 1 from kit_topics where id = ${topicId}`;
  if (!topic) throw notFound("topic");
  const [busy] = await sql`
    select 1 from kit_jobs where topic_id = ${topicId} and kind = 'path' and status in ('queued', 'running', 'waiting') and state->'path'->>'projectKey' = ${body.projectKey}
  `;
  if (busy) throw new HttpError(409, "kit_job_running", `a path for ${body.projectKey} is running already`);
  const state: JobState = {
    path: {
      projectKey: body.projectKey,
      idea: body.idea,
      goal: body.goal,
      learner: body.learner,
      hours: body.hours,
      notes: body.notes,
    },
  };
  const [job] = await sql<{ id: string }[]>`
    insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, created_by)
    values (${topicId}, 'path', 'brief', ${sql.json(state as never)}, ${body.costCap}, ${body.stepwise}, ${by})
    returning id
  `;
  return job!.id;
}

export async function cancelKitJob(sql: Sql, id: string): Promise<void> {
  const job = await kitJob(sql, id);
  if (!["queued", "running", "waiting"].includes(job.status))
    throw new HttpError(409, "kit_job_finished", `the job is ${job.status}`);
  await sql`update kit_jobs set status = 'cancelled', locked_until = null, finished_at = now(), updated_at = now() where id = ${id}`;
  // A person's order: their order hears of it (refund, notice; ADR 0251).
  if (job.kind === "order") await notifyOrder(sql, id);
}
