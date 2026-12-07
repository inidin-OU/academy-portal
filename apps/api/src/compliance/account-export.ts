import type { Sql } from "../db/client.js";
import { acceptancesOf } from "../legal/acceptances.js";

/**
 * The parts of a person's data export that belong to their account itself, not to a membership: the contract
 * texts they agreed to (ADR 0286), their time zones (ADR 0535: the one chosen and the last one their device
 * reported, nothing older), the learning app on the devices paired with the account (ADR 0363, 0386 §5; a
 * membership's devices come with its part) and the app's synced vault (ADR 0389: what is stored and when, never its
 * content, which only the devices can read).
 */
export async function accountExport(sql: Sql, accountId: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {
    contractAcceptances: await acceptancesOf(sql, accountId),
    timeZones: (await sql`select time_zone, detected_time_zone from accounts where id = ${accountId}`)[0] ?? null,
    accountDevices: await sql`
      select d.name, d.platform, d.app_version, d.created_at, d.last_seen_at, d.revoked_at, p.endpoint as push_endpoint, p.created_at as push_since
      from app_devices d left join app_device_push p on p.device_id = d.id where d.account_id = ${accountId} order by d.created_at`,
  };
  const [sync] = await sql`
    select v.id, v.bytes, v.snapshot_generation, v.created_at, v.last_write_at, v.last_used_at,
      (select count(*) from app_sync_ops o where o.vault_id = v.id and not o.pruned) as operations,
      (select count(*) from app_sync_envelopes e where e.vault_id = v.id) as envelopes
    from app_sync_vaults v where v.account_id = ${accountId}`;
  if (sync) out.learningAppSync = { ...sync, note: "encrypted on your devices; the academy cannot read it" };
  return out;
}
