/** Seals the companion's conversations from before ADR 0138 again, under each person's own key. */
import type { FastifyBaseLogger } from "fastify";
import { withTenant, type Sql } from "../db/client.js";
import { KeyDestroyedError, KeyUnavailableError } from "../crypto/kms.js";
import { PersonKeyring } from "../crypto/person-keys.js";

const TEXT_FIELDS = [
  { table: "mentor_conversations", column: "title", field: "mentor_conversations.title" },
  { table: "mentor_messages", column: "text", field: "mentor_messages.text" },
] as const;
const JSON_FIELDS = [
  { table: "mentor_messages", column: "api_content", field: "mentor_messages.api_content" },
  { table: "mentor_messages", column: "sealed_refs", field: "mentor_messages.sealed_refs" },
] as const;

/**
 * Seals one person's conversations from before ADR 0138 (under the organisation's key, or plain)
 * again under the person's own key, acting as that person. Returns how many values were sealed.
 */
export async function resealPerson(sql: Sql, keys: PersonKeyring, tenantId: string, userId: string): Promise<number> {
  return withTenant(sql, { tenantId, userId }, async (tx) => {
    let n = 0;
    for (const f of TEXT_FIELDS) {
      const rows = await tx<
        { id: string; value: string }[]
      >`select id, ${tx(f.column)} as value from ${tx(f.table)} where user_id = ${userId}`;
      for (const r of rows) {
        if (PersonKeyring.sealed(r.value)) continue;
        const plain = await keys.decrypt(tx, { tenantId, userId, field: f.field, purpose: "reseal" }, r.value);
        await tx`update ${tx(f.table)} set ${tx(f.column)} = ${await keys.encrypt(tx, userId, f.field, plain)} where id = ${r.id}`;
        n++;
      }
    }
    for (const f of JSON_FIELDS) {
      const rows = await tx<
        { id: string; value: unknown }[]
      >`select id, ${tx(f.column)} as value from ${tx(f.table)} where user_id = ${userId} and ${tx(f.column)} is not null`;
      for (const r of rows) {
        if (PersonKeyring.sealed(r.value)) continue;
        const plain = await keys.openJson(tx, { tenantId, userId, field: f.field, purpose: "reseal" }, r.value);
        await tx`update ${tx(f.table)} set ${tx(f.column)} = ${tx.json(await keys.sealJson(tx, userId, f.field, plain))} where id = ${r.id}`;
        n++;
      }
    }
    return n;
  });
}

/**
 * Works through `companion_vault_pending` (filled by migration 0211): each person's older
 * conversations are sealed under their own key, then the entry goes. When the organisation's key
 * service is unreachable the entry stays for the next run; when its key was destroyed the older
 * values can't be read by anyone any more and the entry goes too.
 */
export async function migrateVault(sql: Sql, keys: PersonKeyring, log: FastifyBaseLogger): Promise<number> {
  let people = 0;
  for (;;) {
    const batch = await sql<
      { tenantId: string; userId: string }[]
    >`select tenant_id, user_id from companion_vault_pending order by tenant_id, user_id limit 50`;
    if (!batch.length) break;
    let progressed = false;
    for (const p of batch) {
      try {
        await resealPerson(sql, keys, p.tenantId, p.userId);
      } catch (err) {
        if (err instanceof KeyUnavailableError) {
          log.warn(
            { tenantId: p.tenantId },
            "companion vault: the organisation's key service is unavailable; trying again later",
          );
          continue;
        }
        if (!(err instanceof KeyDestroyedError)) throw err;
      }
      await sql`delete from companion_vault_pending where tenant_id = ${p.tenantId} and user_id = ${p.userId}`;
      people++;
      progressed = true;
    }
    if (!progressed) break;
  }
  if (people) log.info({ people }, "companion vault: older conversations sealed under the people's own keys");
  return people;
}
