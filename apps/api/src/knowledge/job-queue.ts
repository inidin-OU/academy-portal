import type { Tx } from "../db/client.js";

/** Queues an organisation-wide job unless one of its kind is waiting or running. */
export async function enqueueJob(
  tx: Tx,
  tenantId: string,
  kind: "taxonomy" | "classify" | "conflicts",
  createdBy: string | null,
): Promise<boolean> {
  const [busy] = await tx`select 1 from knowledge_jobs where kind = ${kind} and status in ('queued', 'running')`;
  if (busy) return false;
  await tx`insert into knowledge_jobs (tenant_id, kind, created_by) values (${tenantId}, ${kind}, ${createdBy})`;
  return true;
}
