import type { Tx } from "../db/client.js";

/**
 * Crypto-shredding takes knowledge data along: what was derived from an organisation's sources is
 * deleted (it can be derived again from the sources), and its connectors are shut out. Runs in the
 * organisation's transaction (RLS scopes it).
 */
export async function forgetKnowledge(tx: Tx): Promise<void> {
  await tx`delete from knowledge_documents`;
  await tx`delete from knowledge_topics`;
  await tx`delete from knowledge_jobs`;
  await tx`update knowledge_sources set cursor = null, last_run = null, updated_at = now()`;
  await tx`update knowledge_connectors set secrets = null, revoked_at = coalesce(revoked_at, now()), updated_at = now()`;
}
