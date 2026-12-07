import type { Sql } from "../db/client.js";
import { localDay, type Day } from "../time/calendar.js";
import { now } from "../time/clock.js";
import { zoneOf, zoneOfPerson, zoneOfTenant } from "../time/zones.js";

/**
 * The day a course factory job counts as today (ADR 0535, addendum "follow-ups"): whoever started the job decides
 * it. A person's own order (`owner_account_id`, ADR 0311): their zone; an organisation's topic: its zone; the
 * platform's own topic: the platform zone. The prompts tell the models this day, so "current" means the same
 * day as for the people the course is for, not the UTC day.
 */
export async function jobZone(sql: Sql, job: { id: string; tenantId: string | null }): Promise<string> {
  const [row] = await sql<
    { ownerAccountId: string | null }[]
  >`select owner_account_id from kit_jobs where id = ${job.id}`;
  if (row?.ownerAccountId) return zoneOfPerson(sql, row.ownerAccountId, job.tenantId);
  if (job.tenantId) return zoneOfTenant(sql, job.tenantId);
  return zoneOf("operation");
}

/** Today for the job, "YYYY-MM-DD", in the zone of whoever started it. */
export async function jobDay(sql: Sql, job: { id: string; tenantId: string | null }, at: Date = now()): Promise<Day> {
  return localDay(await jobZone(sql, job), at);
}
