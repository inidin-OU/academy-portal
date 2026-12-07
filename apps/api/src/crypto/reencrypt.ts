import { asSystem, type Tx } from "../db/client.js";
import { Keyring } from "./keyring.js";

/**
 * Every encrypted field: table, primary key, column, kind. Add new encrypted
 * columns here so rotation and re-encryption cover them.
 */
export const ENCRYPTED_FIELDS = [
  { table: "hr_connections", column: "credentials", kind: "json-text" },
  { table: "hr_connections", column: "hook_secrets", kind: "json" },
  { table: "webhook_subscriptions", column: "secret", kind: "text" },
  { table: "external_trainings", column: "file_key", kind: "text" },
  // The companion's conversations are sealed under the person's key, not the tenant's (ADR 0138).
  { table: "bookings", column: "notes", kind: "json" },
  { table: "integration_settings", column: "api_key", kind: "text" },
  { table: "integration_settings", column: "webhook_secret", kind: "text" },
  // AI connections keep the label of the settings their first keys came from (ADR 0109); the
  // platform's own rows have no tenant and are sealed with the platform key instead.
  { table: "ai_connections", column: "api_key", kind: "text", field: "integration_settings.api_key" },
  { table: "translation_documents", column: "deepl_key", kind: "text" },
  { table: "conversations", column: "subject", kind: "text" },
  { table: "messages", column: "body", kind: "text" },
  { table: "learner_notes", column: "doc", kind: "json" },
  { table: "live_notes", column: "doc", kind: "json" },
  { table: "mentoring_workspaces", column: "goal", kind: "json" },
  { table: "mentoring_messages", column: "body", kind: "text" },
  { table: "live_transcript", column: "text", kind: "text" },
  { table: "knowledge_connectors", column: "secrets", kind: "json" },
  { table: "knowledge_sources", column: "cursor", kind: "text" },
  { table: "knowledge_sources", column: "notify_secret", kind: "text" },
  { table: "knowledge_documents", column: "summary", kind: "text" },
  { table: "knowledge_documents", column: "reasons", kind: "text" },
  { table: "knowledge_document_chunks", column: "text", kind: "text" },
  { table: "knowledge_conflicts", column: "summary", kind: "text" },
  { table: "knowledge_review_connections", column: "api_key", kind: "text" },
  // The consent of people shown as own avatars or cloned voices (ADR 0288).
  { table: "likeness_consents", column: "subject_name", kind: "text" },
  { table: "likeness_consents", column: "subject_email", kind: "text" },
  { table: "likeness_consents", column: "scope", kind: "text" },
  { table: "likeness_consents", column: "evidence_note", kind: "text" },
  { table: "likeness_consents", column: "revoke_reason", kind: "text" },
] as const;

/**
 * Re-encrypts a tenant's fields under its active key (after rotation or a
 * switch to the tenant's own key service), so older keys can then be
 * retired for good. Returns how many values were rewritten per field.
 */
export async function reencryptTenant(tx: Tx, keyring: Keyring, tenantId: string): Promise<Record<string, number>> {
  // Private spaces (mentoring) are re-encrypted too, though no one here may read them.
  await asSystem(tx);
  // And what is in the trash (ADR 0326): a restore after the old key is retired must still read it.
  await tx`select set_config('app.trash', 'on', true)`;
  const [active] = await tx<
    { id: string }[]
  >`select id from tenant_keys where tenant_id = ${tenantId} and status = 'active'`;
  const out: Record<string, number> = {};
  for (const f of ENCRYPTED_FIELDS) {
    const name = "field" in f ? f.field : `${f.table}.${f.column}`;
    const rows = await tx<{ id: string; value: unknown }[]>`
      select id, ${tx(f.column)} as value from ${tx(f.table)} where tenant_id = ${tenantId} and ${tx(f.column)} is not null
    `;
    let n = 0;
    for (const r of rows) {
      const value = f.kind === "json-text" ? JSON.parse(r.value as string) : r.value;
      const keyId = Keyring.keyIdOf(value);
      // Plaintext from before encryption existed is encrypted too.
      if (active && keyId === active.id) continue;
      const sealed =
        f.kind === "text"
          ? await keyring.encrypt(tx, tenantId, name, await keyring.decrypt(tx, tenantId, name, value as string))
          : await keyring.sealJson(tx, tenantId, name, await keyring.openJson(tx, tenantId, name, value));
      const next =
        f.kind === "text" ? (sealed as string) : f.kind === "json-text" ? JSON.stringify(sealed) : tx.json(sealed);
      await tx`update ${tx(f.table)} set ${tx(f.column)} = ${next} where id = ${r.id}`;
      n++;
    }
    out[`${f.table}.${f.column}`] = n;
  }
  return out;
}
