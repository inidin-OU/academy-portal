import type { KnowledgeLimits, KnowledgeUsage } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { planKnowledgeLimits } from "../billing/plans.js";
import { tenantDaySql } from "../time/customer.js";

/**
 * What an organisation may hold of its knowledge sources (ADR 0022): the platform's limits for it,
 * else its published plan's quotas (ADR 0098), else the server's defaults.
 */
export async function knowledgeLimits(
  tx: Tx | Sql,
  tenantId: string,
  defaults: KnowledgeLimits,
): Promise<KnowledgeLimits> {
  const [t] = await tx<{ documents: number | null; storageMb: number | null; fileReads: number | null }[]>`
    select knowledge_max_documents as documents, knowledge_max_storage_mb as storage_mb, knowledge_max_file_reads as file_reads
    from tenants where id = ${tenantId}
  `;
  const plan = await planKnowledgeLimits(tx, tenantId);
  return {
    documents: t?.documents ?? plan?.documents ?? defaults.documents,
    storageMb: t?.storageMb ?? plan?.storageMb ?? defaults.storageMb,
    fileReadsPerDay: t?.fileReads ?? defaults.fileReadsPerDay,
  };
}

/** Documents that count against the limit: those the portal holds or is about to read. */
export const HELD = ["awaiting_content", "pending", "processing", "quarantined", "ready", "review"] as const;

/** How much the organisation holds (in its tenant context); files read today: its own day (ADR 0535, stage 2). */
export async function knowledgeUsage(tx: Tx): Promise<KnowledgeUsage> {
  const [u] = await tx<{ documents: number; storageBytes: string | null; fileReadsToday: number | null }[]>`
    select (select count(*)::int from knowledge_documents where status = any(${HELD as unknown as string[]})) as documents,
      (select sum(stored_bytes)::text from knowledge_documents) as storage_bytes,
      (select files from knowledge_file_reads where day = ${tenantDaySql(tx)}) as file_reads_today
  `;
  return {
    documents: u?.documents ?? 0,
    storageBytes: Number(u?.storageBytes ?? 0),
    fileReadsToday: u?.fileReadsToday ?? 0,
  };
}

/**
 * Counts a file the portal reads for the organisation today (its own day, ADR 0535), unless the day's limit is
 * reached (then false, and nothing is counted).
 */
export async function takeFileRead(tx: Tx, tenantId: string, limit: number): Promise<boolean> {
  const [row] = await tx`
    insert into knowledge_file_reads (tenant_id, day, files) values (${tenantId}, ${tenantDaySql(tx, tenantId)}, 1)
    on conflict (tenant_id, day) do update set files = knowledge_file_reads.files + 1 where knowledge_file_reads.files < ${limit}
    returning files
  `;
  return !!row;
}

/** Whether passages of this many bytes still fit, besides what the organisation's other documents hold. */
export async function storageFits(tx: Tx, documentId: string, bytes: number, limitMb: number): Promise<boolean> {
  const [r] = await tx<
    { others: string | null }[]
  >`select sum(stored_bytes)::text as others from knowledge_documents where id <> ${documentId}`;
  return Number(r?.others ?? 0) + bytes <= limitMb * 1024 * 1024;
}
