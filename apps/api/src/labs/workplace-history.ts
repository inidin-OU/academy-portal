import type {
  WorkplaceCheckRunView,
  WorkplaceCheckTrigger,
  WorkplaceCheckView,
  WorkplaceQueuedEventView,
} from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";

/**
 * The workplace lab's check history (ADR 0557): every run of a learner's scenario checks, kept with the lab
 * project (deleted with it), at most the newest RUNS_KEPT per project. Read by the project's owner and the
 * trainers of its class only; the routes decide that, this module only reads and writes.
 */

/** Runs kept per project: older ones go when a new one comes. */
export const RUNS_KEPT = 200;

export type ChecksRead = { ok: true; scenario: string; checks: WorkplaceCheckView[] } | { ok: false; reason: string };

export interface CheckRunRecord {
  tenantId: string | null;
  projectId: string;
  sessionId: string | null;
  trigger: WorkplaceCheckTrigger;
  by: { userId: string } | { accountId: string } | null;
  milestoneKey?: string | null;
  read: ChecksRead;
}

/** Keeps one run (on the owner connection, inside the project's organisation) and trims the project's oldest. */
export async function recordCheckRun(sql: Sql, run: CheckRunRecord): Promise<void> {
  const { read } = run;
  const results = read.ok ? read.checks : [];
  const passed = results.filter((c) => c.passed).length;
  await sql.begin(async (raw) => {
    const tx = raw as unknown as Tx;
    if (run.tenantId) await tx`select set_config('app.tenant_id', ${run.tenantId}, true)`;
    await tx`
      insert into lab_workplace_check_runs (tenant_id, project_id, session_id, trigger, user_id, account_id, milestone_key,
        scenario, ok, error, passed, total, results)
      values (${run.tenantId}, ${run.projectId}, ${run.sessionId}, ${run.trigger},
        ${run.by && "userId" in run.by ? run.by.userId : null}, ${run.by && "accountId" in run.by ? run.by.accountId : null},
        ${run.milestoneKey ?? null}, ${read.ok ? read.scenario.slice(0, 200) : ""}, ${read.ok},
        ${read.ok ? null : read.reason.slice(0, 300)}, ${passed}, ${results.length}, ${tx.json(results as never)})`;
    await tx`
      delete from lab_workplace_check_runs where project_id = ${run.projectId} and id < (
        select id from lab_workplace_check_runs where project_id = ${run.projectId} order by id desc offset ${RUNS_KEPT - 1} limit 1)`;
  });
}

/** Records a run without ever failing the caller: a lost history line is logged, the checks still answer. */
export function keepCheckRun(sql: Sql, log: { error(obj: unknown, msg?: string): void }, run: CheckRunRecord) {
  return recordCheckRun(sql, run).catch((err: unknown) =>
    log.error({ err, project: run.projectId }, "keeping a workplace check run failed"),
  );
}

/** Keeps what a milestone's workplace tests read, one run each. */
export async function keepMilestoneReads(
  sql: Sql,
  log: { error(obj: unknown, msg?: string): void },
  at: { project: { id: string; tenantId: string | null }; sessionId: string; by: CheckRunRecord["by"]; key: string },
  reads: ChecksRead[],
): Promise<void> {
  const run = { tenantId: at.project.tenantId, projectId: at.project.id, sessionId: at.sessionId, by: at.by };
  for (const read of reads) await keepCheckRun(sql, log, { ...run, trigger: "milestone", milestoneKey: at.key, read });
}

interface RunRow {
  id: string;
  createdAt: Date;
  trigger: WorkplaceCheckTrigger;
  by: string | null;
  milestoneKey: string | null;
  scenario: string;
  ok: boolean;
  error: string | null;
  passed: number;
  total: number;
  results: WorkplaceCheckView[];
}

/** The checks that differ from the run before, as they are now; null when there is nothing to compare. */
function changesSince(run: RunRow, before: RunRow | undefined): WorkplaceCheckRunView["changes"] {
  if (!before || !run.ok || !before.ok) return null;
  const was = new Map(before.results.map((c) => [c.key, c.passed]));
  return run.results
    .filter((c) => was.get(c.key) !== c.passed)
    .map((c) => ({ key: c.key, title: c.title, passed: c.passed }));
}

/** A project's runs, newest first, a page at a time; each with its change against the run before. */
export async function checkRuns(
  tx: Tx,
  projectId: string,
  opts: { before?: number; limit: number },
): Promise<{ runs: WorkplaceCheckRunView[]; next: number | null }> {
  // One more than asked for: the oldest shown is compared with it.
  const rows = await tx<RunRow[]>`
    select r.id, r.created_at, r.trigger, u.name as by, r.milestone_key, r.scenario, r.ok, r.error,
      r.passed, r.total, r.results
    from lab_workplace_check_runs r
    left join users u on u.id = r.user_id
    where r.project_id = ${projectId} ${opts.before ? tx`and r.id < ${opts.before}` : tx``}
    order by r.id desc limit ${opts.limit + 1}`;
  const runs = rows.slice(0, opts.limit).map((r, i) => ({
    id: Number(r.id),
    at: r.createdAt.toISOString(),
    trigger: r.trigger,
    by: r.by,
    milestoneKey: r.milestoneKey,
    scenario: r.scenario,
    ok: r.ok,
    error: r.error,
    passed: r.passed,
    total: r.total,
    results: r.results,
    changes: changesSince(r, rows[i + 1]),
  }));
  return { runs, next: rows.length > opts.limit ? (runs.at(-1)?.id ?? null) : null };
}

/** The newest run and the waiting events of each of the copies, for the class overview. */
export async function copySummaries(
  tx: Tx,
  projectIds: string[],
): Promise<Map<string, { last: { at: string; ok: boolean; passed: number; total: number } | null; queued: number }>> {
  const out = new Map<
    string,
    { last: { at: string; ok: boolean; passed: number; total: number } | null; queued: number }
  >();
  if (!projectIds.length) return out;
  const rows = await tx<
    {
      projectId: string;
      at: Date | null;
      ok: boolean | null;
      passed: number | null;
      total: number | null;
      queued: number;
    }[]
  >`
    select p.id as project_id, r.created_at as at, r.ok, r.passed, r.total,
      (select count(*)::int from lab_workplace_queued_events q
        where q.project_id = p.id and q.status = 'queued' and q.expires_at > now()) as queued
    from unnest(${projectIds}::uuid[]) as p (id)
    left join lateral (
      select created_at, ok, passed, total from lab_workplace_check_runs
      where project_id = p.id order by id desc limit 1
    ) r on true`;
  for (const r of rows)
    out.set(r.projectId, {
      last: r.at ? { at: r.at.toISOString(), ok: !!r.ok, passed: r.passed ?? 0, total: r.total ?? 0 } : null,
      queued: r.queued,
    });
  return out;
}

/** The class events kept for a project, newest first; a waiting one past its time shows as expired. */
export async function queuedEventsOf(tx: Tx, projectId: string): Promise<WorkplaceQueuedEventView[]> {
  const rows = await tx<
    {
      id: string;
      name: string;
      title: string;
      status: WorkplaceQueuedEventView["status"];
      reason: string | null;
      by: string | null;
      createdAt: Date;
      expiresAt: Date;
      doneAt: Date | null;
    }[]
  >`
    select q.id, q.name, q.title,
      case when q.status = 'queued' and q.expires_at <= now() then 'expired' else q.status end as status,
      q.reason, u.name as by, q.created_at, q.expires_at, q.done_at
    from lab_workplace_queued_events q left join users u on u.id = q.queued_by
    where q.project_id = ${projectId}
    order by q.created_at desc limit 100`;
  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    doneAt: r.doneAt?.toISOString() ?? null,
  }));
}
