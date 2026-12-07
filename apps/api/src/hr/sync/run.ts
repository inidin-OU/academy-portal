/**
 * One run of an organisation's HR connection, in three steps: start it in one transaction, read the people outside
 * any transaction, then compare and apply them in a second one.
 */
import type { HrRunView } from "@academy/contracts";
import { revokeTokens } from "../../auth/plugin.js";
import { isUniqueViolation, withTenant } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { flushHrIdentities } from "../identity.js";
import { hrRunZone, type HrPerson } from "../source.js";
import { assertHrAdmin, localTime, stale, validatePeople } from "./checks.js";
import { compare } from "./compare.js";
import { finishRun, type RunCtx } from "./finish.js";
import { sourceFor } from "./sources.js";
import {
  F_HR_CREDENTIALS,
  toRun,
  type ConnectionRow,
  type HrCredentials,
  type HrDeps,
  type RunOptions,
  type RunRow,
} from "./types.js";

/**
 * One run of an organisation's HR connection (ADR 0039). Reads everyone from the HR system, then
 * in one transaction finds or creates the people here, writes the fields the HR system leads
 * through the shared employment writer, suspends people who left and reactivates those the sync
 * had suspended, and keeps department or location teams in step. A preview does all of this
 * without writing and lists what would happen.
 */
export async function runHrSync(deps: HrDeps, tenantId: string, opts: RunOptions): Promise<HrRunView> {
  const { c, creds, runId } = await startRun(deps, tenantId, opts);
  const ctx: RunCtx = { deps, tenantId, opts, c, runId };

  let people: HrPerson[];
  try {
    people = await readPeople(deps, c, creds);
  } catch (err) {
    const e = providerFailure(err);
    return finishRun(
      ctx,
      "failed",
      {},
      e instanceof Error ? e.message.slice(0, 500) : "the HR system could not be read",
      e instanceof HttpError ? e.code : null,
    );
  }

  const suspended: string[] = [];
  try {
    const run = await applySnapshot(ctx, people, suspended);
    for (const id of suspended) await revokeTokens(deps.redis, id);
    await flushHrIdentities(deps, tenantId).catch((err) =>
      deps.log?.error({ err, tenantId }, "HR identity effects pending retry"),
    );
    return run;
  } catch (err) {
    return finishRun(
      ctx,
      "failed",
      {},
      err instanceof Error ? err.message.slice(0, 500) : String(err),
      err instanceof HttpError ? err.code : null,
    );
  }
}

/** Checks that the run may start, closes expired runs, opens the credentials and inserts the run. */
async function startRun(
  deps: HrDeps,
  tenantId: string,
  opts: RunOptions,
): Promise<{ c: ConnectionRow; creds: HrCredentials; runId: string }> {
  return withTenant(deps.sql, { tenantId }, async (tx) => {
    await tx`select id from tenants where id = ${tenantId} for update`;
    await assertHrAdmin(tx, opts.actorId);
    const [c] = await tx<ConnectionRow[]>`select *, last_sync_day::text from hr_connections for update`;
    if (!c) throw notFound("HR connection");
    assertRunDue(deps, c, opts);
    if (opts.previewRunId) {
      const [preview] = await tx`select id from hr_runs where id = ${opts.previewRunId} and connection_id = ${c.id}
        and mode = 'preview' and status = 'succeeded' and config_revision = ${c.revision}
        and preview_fingerprint is not null and finished_at > clock_timestamp() - interval '30 minutes'`;
      if (!preview) throw stale();
    }
    await tx`update hr_runs set status = 'failed', finished_at = now(), error = 'Run lease expired. No unfinished snapshot was applied.', error_code = 'hr_run_expired'
      where connection_id = ${c.id} and status = 'running' and lease_expires_at <= clock_timestamp()`;
    const creds = await deps.keyring.openJson<{ clientId: string; clientSecret: string }>(
      tx,
      tenantId,
      F_HR_CREDENTIALS,
      JSON.parse(c.credentials),
    );
    try {
      const [run] = await tx<{ id: string }[]>`
        insert into hr_runs (tenant_id, connection_id, mode, trigger, config_revision) values (${tenantId}, ${c.id}, ${opts.mode}, ${opts.trigger}, ${c.revision}) returning id
      `;
      return { c, creds, runId: run!.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "hr_run_running", "a run is already going on");
      throw err;
    }
  });
}

/** Refuses a webhook or daily run that is not due, and an apply the connection is not confirmed or enabled for. */
function assertRunDue(deps: HrDeps, c: ConnectionRow, opts: RunOptions): void {
  if (
    opts.trigger === "webhook" &&
    (c.hookRequestedSeq === c.hookProcessedSeq || (c.hookRetryAt && c.hookRetryAt > (deps.clock?.() ?? new Date())))
  )
    throw new HttpError(409, "hr_run_not_due", "No pending HR webhook run is due.");
  const now = localTime(deps.clock?.() ?? new Date(), c.syncTimeZone);
  if (opts.trigger === "schedule" && (now.hour < c.syncHour || (c.lastSyncDay !== null && c.lastSyncDay >= now.day)))
    throw new HttpError(409, "hr_run_not_due", "The local daily run is not due.");
  if (opts.mode === "apply" && !c.confirmedAt && (opts.trigger !== "manual" || !opts.previewRunId))
    throw new HttpError(409, "hr_not_confirmed", "confirm a preview first");
  if (opts.mode === "apply" && opts.trigger !== "manual" && !c.enabled)
    throw new HttpError(409, "hr_not_confirmed", "connection is disabled");
}

/** Everyone from the HR system, refused when the snapshot is ambiguous. */
async function readPeople(deps: HrDeps, c: ConnectionRow, creds: HrCredentials): Promise<HrPerson[]> {
  // "Today" of the HR system's data is the connection's day (ADR 0045, ADR 0535 W4).
  const people = await hrRunZone.run(c.syncTimeZone, () => sourceFor(deps, c, creds).people());
  validatePeople(people, c.matchBy);
  return people;
}

/**
 * Compares and applies the people in one transaction, after checking again that the actor, the connection's
 * revision and the run's lease still hold; then marks the run succeeded and the webhook requests it covered.
 */
async function applySnapshot(ctx: RunCtx, people: HrPerson[], suspended: string[]): Promise<HrRunView> {
  const { deps, tenantId, opts, c, runId } = ctx;
  return withTenant(deps.sql, { tenantId }, async (tx) => {
    // Same order as settings, manual employment changes and hierarchy validation.
    await tx`select id from tenants where id = ${tenantId} for update`;
    const [current] = await tx<ConnectionRow[]>`select * from hr_connections where id = ${c.id} for update`;
    await assertHrAdmin(tx, opts.actorId);
    if (!current || current.revision !== c.revision) throw stale();
    const [claimed] =
      await tx`select id from hr_runs where id = ${runId} and status = 'running' and lease_expires_at > clock_timestamp() for update`;
    if (!claimed) throw new HttpError(409, "hr_run_expired", "This run expired. Start a new run.");
    const day = localTime(deps.clock?.() ?? new Date(), c.syncTimeZone).day;
    const counts = await compare(tx, { tenantId, c, people, runId, opts, suspended, day, identities: deps.identities });
    if (opts.mode === "apply" && !c.confirmedAt)
      await tx`update hr_connections set confirmed_at = now() where id = ${c.id}`;
    const [done] = await tx<RunRow[]>`update hr_runs set status = 'succeeded', counts = ${tx.json(counts)},
        error = ${counts.error ? "some people could not be taken over; see the list" : null}, finished_at = now() where id = ${runId} returning *`;
    await tx`update hr_connections set last_run_at = now() ${opts.mode === "apply" ? tx`, last_success_at = now(), last_sync_day = ${day}::date, failure_alerted_at = null` : tx``} where id = ${c.id}`;
    // Covers exactly the requests present before this fetch. Later arrivals remain pending.
    if (opts.mode === "apply")
      await tx`update hr_connections set hook_processed_seq = greatest(hook_processed_seq, ${c.hookRequestedSeq}::bigint),
        hook_retry_at = null where id = ${c.id} and hook_revision = ${c.hookRevision}`;
    return toRun(done!);
  });
}
