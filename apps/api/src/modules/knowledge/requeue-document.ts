/** Schedules knowledge analysis again after a document decision. */
import type { Tx } from "../../db/client.js";

/**
 * A document to be analysed again: with its passages it waits for the analysis; without them (left
 * out, personal data, only its structure kept, ADR 0479) it is read again from its source.
 */
export async function analyseAgain(tx: Tx, id: string): Promise<string> {
  const [count] = await tx<{ n: number }[]>`
    select (case when people_use = 'structure' then 0
      else (select count(*) from knowledge_document_chunks where document_id = ${id}) end)::int as n
    from knowledge_documents where id = ${id}
  `;
  const n = count?.n ?? 0;
  const status = n ? "pending" : "awaiting_content";
  // Analysed again on purpose: one to be skipped isn't any more (ADR 0494); left out again, it is again.
  await tx`
    update knowledge_documents set status = ${status}, status_reason = null, decision = null, decided_by = null, decided_at = null,
      handling = case when handling = 'skip' then 'auto' else handling end,
      handling_by = case when handling = 'skip' then null else handling_by end,
      etag = case when ${n} = 0 then '' else etag end, content_hash = case when ${n} = 0 then null else content_hash end,
      attempts = 0, run_after = now(), locked_until = null, updated_at = now()
    where id = ${id}
  `;
  return status;
}
