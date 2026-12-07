import { rm } from "node:fs/promises";
import { hostname } from "node:os";
import type postgres from "postgres";
import { withTenant, type Sql } from "../db/client.js";
import type { Progress, StoreCheckpoint } from "./passage-store.js";

/**
 * Durable intake jobs (ADR 0472): a received file waits as a row, not in a process's memory. The
 * file lies on the node that received it, so only that node takes the job; a lease shows it is
 * being read, and a checkpoint says how far, so a restart goes on where it stopped. One
 * organisation takes at most `perTenant` of the node's readers, so its huge file doesn't starve the
 * others.
 */

/** The node this process runs on: its received files lie here. */
export const NODE = hostname();
const LEASE = "10 minutes";
/** A job not touched for this long belongs to a node that is gone: its document is asked for again. */
const ABANDONED = "1 day";

export interface IntakeJob {
  id: string;
  tenantId: string;
  documentId: string;
  path: string;
  name: string;
  attempts: number;
  checkpoint: { store?: StoreCheckpoint; [key: string]: unknown } | null;
}

/** Queues a received file; a job of the same document before it gives way (its file is returned, to delete). */
export async function queueJob(
  sql: Sql,
  job: { tenantId: string; documentId: string; path: string; name: string },
): Promise<string | null> {
  return withTenant(sql, { tenantId: job.tenantId }, async (tx) => {
    const [before] = await tx<{ path: string; node: string }[]>`
      select path, node from knowledge_intake_jobs where document_id = ${job.documentId} for update
    `;
    await tx`
      insert into knowledge_intake_jobs (tenant_id, document_id, node, path, name)
      values (${job.tenantId}, ${job.documentId}, ${NODE}, ${job.path}, ${job.name})
      on conflict (document_id) do update set node = excluded.node, path = excluded.path, name = excluded.name,
        status = 'queued', attempts = 0, locked_until = null, run_after = now(), checkpoint = null, updated_at = now()
    `;
    return before && before.node === NODE && before.path !== job.path ? before.path : null;
  });
}

/**
 * Takes the next job of this node (runs as the table owner, across organisations): first those of
 * organisations with the fewest jobs running, then the oldest; a running job whose lease ran out is
 * taken again.
 */
export async function claimJob(sql: Sql, perTenant: number): Promise<IntakeJob | null> {
  const [job] = await sql<IntakeJob[]>`
    with running as (
      select tenant_id, count(*)::int as n from knowledge_intake_jobs
      where status = 'running' and locked_until >= now() group by tenant_id
    )
    update knowledge_intake_jobs set status = 'running', locked_until = now() + ${LEASE}::interval,
      attempts = attempts + 1, updated_at = now()
    where id = (
      select j.id from knowledge_intake_jobs j left join running r on r.tenant_id = j.tenant_id
      where j.node = ${NODE} and j.run_after <= now() and (j.status = 'queued' or j.locked_until < now())
        and coalesce(r.n, 0) < ${perTenant}
      order by coalesce(r.n, 0), j.created_at
      limit 1 for update of j skip locked
    )
    returning id, tenant_id, document_id, path, name, attempts, checkpoint
  `;
  return job ?? null;
}

/**
 * Keeps the lease and where reading stands. Every change names the job's file: a newer file of the
 * same document replaced the row, and this reading must not touch it.
 */
export async function saveCheckpoint(sql: Sql, job: IntakeJob, checkpoint: IntakeJob["checkpoint"]): Promise<void> {
  job.checkpoint = checkpoint;
  await withTenant(
    sql,
    { tenantId: job.tenantId },
    (tx) => tx`
      update knowledge_intake_jobs set checkpoint = ${tx.json(checkpoint as unknown as postgres.JSONValue)},
        locked_until = now() + ${LEASE}::interval, updated_at = now()
      where id = ${job.id} and path = ${job.path}
    `,
  );
}

/** How far the job's document is read, shown in the list ("page 120 of 800"). */
export async function showProgress(sql: Sql, job: IntakeJob, progress: Progress): Promise<void> {
  await withTenant(
    sql,
    { tenantId: job.tenantId },
    (tx) => tx`
      update knowledge_documents set progress = ${tx.json(progress as unknown as postgres.JSONValue)}
      where id = ${job.documentId} and status = 'processing'
    `,
  );
}

/** The job is done (its file is deleted by the caller). */
export async function finishJob(sql: Sql, job: IntakeJob): Promise<void> {
  await withTenant(
    sql,
    { tenantId: job.tenantId },
    (tx) => tx`delete from knowledge_intake_jobs where id = ${job.id} and path = ${job.path}`,
  );
}

/** Tries the job again later, from its checkpoint. */
export async function retryJob(sql: Sql, job: IntakeJob, seconds: number): Promise<void> {
  await withTenant(
    sql,
    { tenantId: job.tenantId },
    (tx) => tx`
      update knowledge_intake_jobs set status = 'queued', locked_until = null,
        run_after = now() + make_interval(secs => ${seconds}), updated_at = now()
      where id = ${job.id} and path = ${job.path}
    `,
  );
}

/** The files this node's jobs and uploads in parts still need (the sweep keeps them). */
export async function filesInUse(sql: Sql): Promise<Set<string>> {
  const rows = await sql<{ path: string }[]>`
    select path from knowledge_intake_jobs where node = ${NODE}
    union all select path from knowledge_chunked_uploads where node = ${NODE}
  `;
  return new Set(rows.map((r) => r.path));
}

/** Uploads in parts past their 24 hours go, with their files on this node (ADR 0475). */
export async function expireParts(sql: Sql): Promise<void> {
  const gone = await sql<{ path: string; node: string }[]>`
    delete from knowledge_chunked_uploads where expires_at <= now() returning path, node
  `;
  for (const g of gone) if (g.node === NODE) await rm(g.path, { force: true });
}

/** Whether this node has jobs waiting or running (tests, shutdown). */
export async function jobsWaiting(sql: Sql): Promise<boolean> {
  const [row] = await sql`select 1 from knowledge_intake_jobs where node = ${NODE} and run_after <= now() limit 1`;
  return Boolean(row);
}

/**
 * Jobs whose file is gone, on this node (a missing file) or with a node that hasn't touched them for
 * a day: their documents wait for their content again (a connector sends it on its next sync).
 */
export async function dropLostJobs(sql: Sql, lost: string[] = []): Promise<void> {
  await sql`
    with gone as (
      delete from knowledge_intake_jobs
      where (node = ${NODE} and path = any(${lost})) or updated_at < now() - ${ABANDONED}::interval
      returning document_id
    )
    update knowledge_documents d set status = 'awaiting_content', status_reason = 'reader_unavailable', etag = '',
      progress = null, intake_token = null, updated_at = now()
    from gone where d.id = gone.document_id
  `;
}
