/**
 * The platform's retention (ADR 0324) of its AI records, the console's log of AI outages and the platform's support
 * tickets: what the sweep deletes and what is due next.
 */
import type { Sql } from "../db/client.js";
import { consoleTickets } from "../db/console-schema.js";
import { deleteErasedFiles, erasableKey } from "../compliance/erasure-files.js";
import { BATCH, MAX_BATCHES, type Db, type Forecast, type PlatformRetentionDeps } from "./platform-plan.js";

/** The records of AI calls that are the platform's: without an organisation, or served by the platform's AI (ADR 0313). */
export const platformAiUsage = (sql: Db) => sql`(ai_usage.tenant_id is null or coalesce(ai_usage.served_by_platform,
  exists (select 1 from users x where x.id = ai_usage.user_id and x.external)))`;

/** The console's log of total AI outages (ADR 0547) past the months of the AI records, in batches like the others. */
export async function sweepOutages(sql: Sql, months: number): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const done = await sql`delete from platform.ai_outages where id in (
      select id from platform.ai_outages where last_at < now() - make_interval(months => ${months}) limit ${BATCH})`;
    total += done.count;
    if (done.count < BATCH) break;
  }
  return total;
}

/**
 * Platform tickets three years after closing (the console's tickets_sweep decides and deletes them,
 * its ADR 0004); their attachments' files are queued for the store in the same transaction.
 */
export async function sweepTickets(deps: PlatformRetentionDeps, months: number): Promise<number> {
  const { sql } = deps;
  if (!(await consoleTickets(sql))) return 0;
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const n = await sql.begin(async (tx) => {
      const [r] = await tx<
        { r: { deleted: number; withFiles: string[] } }[]
      >`select platform.tickets_sweep(${months}, 200) as r`;
      const out = r?.r ?? { deleted: 0, withFiles: [] };
      const keys = out.withFiles
        .map((id) => `tickets/${id}`)
        .filter(erasableKey)
        .map((k) => ({ objectKey: k }));
      if (keys.length) await tx`insert into erasure_file_cleanup ${tx(keys, "objectKey")} on conflict do nothing`;
      return out.deleted;
    });
    total += n;
    if (n < 200) break;
  }
  if (total) await deleteErasedFiles(deps);
  return total;
}

/** What the console's sweep of platform tickets will take (its tickets_sweep_forecast). */
export async function forecastTickets(sql: Sql, months: number): Promise<Forecast> {
  if (!(await consoleTickets(sql))) return { dueNow: 0, within30Days: 0, nextAt: null };
  const [r] = await sql<{ r: Forecast }[]>`select platform.tickets_sweep_forecast(${months}) as r`;
  return r?.r ?? { dueNow: 0, within30Days: 0, nextAt: null };
}
