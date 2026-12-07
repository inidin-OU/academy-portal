/** The runs nobody starts by hand: each connection's daily run and the runs HR webhooks asked for. */
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { flushHrIdentities } from "../identity.js";
import { scrubErasedHrPeople } from "../privacy.js";
import { runHrSync } from "./run.js";
import type { HrDeps } from "./types.js";

/** The daily run of every connection whose hour has come (from the hourly sweep). */
export async function dueHrConnections(sql: Sql, at: Date): Promise<{ tenantId: string }[]> {
  return sql<{ tenantId: string }[]>`
    select tenant_id from hr_connections
    where enabled and confirmed_at is not null and sync_hour <= extract(hour from ${at}::timestamptz at time zone sync_time_zone)
      and (last_sync_day is null or last_sync_day < (${at}::timestamptz at time zone sync_time_zone)::date)
      -- No HR system reaches an organisation whose contract ended (organisation/contract-end.ts).
      and not exists (select 1 from organisation_restrictions r where r.tenant_id = hr_connections.tenant_id and r.kind = 'termination' and r.lifted_at is null and r.effective_at <= now())
      and not exists (select 1 from organisation_switch_requests w where w.tenant_id = hr_connections.tenant_id and w.withdrawn_at is null and w.transition_until <= now())
  `;
}

/** Runs each due daily sync; one that is not due or already running is passed over, other failures are logged. */
export async function runDueHrSyncs(deps: HrDeps, log: { error(obj: unknown, msg?: string): void }): Promise<void> {
  const due = await dueHrConnections(deps.sql, deps.clock?.() ?? new Date());
  for (const { tenantId } of due) {
    await runHrSync(deps, tenantId, { mode: "apply", trigger: "schedule" }).catch((err) => {
      if (err instanceof HttpError && (err.code === "hr_run_not_due" || err.code === "hr_run_running")) return;
      log.error({ err, tenantId }, "HR sync failed");
    });
  }
}

/** Durable coalesced work uses the existing run leases and log, including crash recovery. */
export async function dueHrWebhookConnections(sql: Sql, at: Date): Promise<{ tenantId: string }[]> {
  return sql<{ tenantId: string }[]>`select tenant_id from hr_connections c
    where enabled and confirmed_at is not null and hook_secrets is not null and hook_requested_seq > hook_processed_seq
      and (hook_retry_at is null or hook_retry_at <= ${at})
      and not exists (select 1 from hr_runs r where r.connection_id = c.id and r.status = 'running' and r.lease_expires_at > clock_timestamp())
    order by hook_received_at limit 100`;
}

/**
 * The webhook sweep: retries pending identity effects, scrubs erased people, drops week-old receipts, then runs each
 * connection a webhook asked for.
 */
export async function runPendingHrWebhooks(
  deps: HrDeps,
  log: { error(obj: unknown, msg?: string): void },
): Promise<void> {
  await flushHrIdentities(deps).catch((err) => log.error({ err }, "HR identity effects pending retry"));
  await scrubErasedHrPeople(deps.sql, deps.identities);
  await deps.sql`delete from hr_hook_receipts where received_at < now() - interval '7 days'`;
  const due = await dueHrWebhookConnections(deps.sql, deps.clock?.() ?? new Date());
  for (const { tenantId } of due) {
    await runHrSync(deps, tenantId, { mode: "apply", trigger: "webhook" }).catch((err) => {
      if (
        err instanceof HttpError &&
        ["hr_run_running", "hr_run_not_due", "hr_not_confirmed", "not_found"].includes(err.code)
      )
        return;
      log.error({ err, tenantId }, "HR webhook sync failed");
    });
  }
}
