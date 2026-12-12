// Moves the organisations' platform-managed data keys to the key service of the settings, without touching the data.
import type { Sql } from "../db/client.js";
import { wrapperFor, type TenantKeySource, type TenantWrapping } from "./tenant-wrap.js";

/**
 * The re-wrap (ADR 0618): every platform-managed tenant key (active and retired, never a destroyed one or one of
 * an organisation's own key service) that another service wrapped is opened with that one and wrapped anew by the
 * preferred one. TENANT_KEY_SOURCE=okms moves them from the master key to OVHcloud's KMS; `platform` back again
 * (a rollback). The data key itself stays the same, so no field and no file is encrypted anew.
 *
 * Resumable and idempotent: it looks only at rows still wrapped elsewhere, in batches by id, and writes a row only
 * while it holds what was read (a key destroyed meanwhile stays destroyed). Run it again after a stop or a refusal
 * and it goes on where it left off. It reads every organisation's rows: run it as the role that owns the schema
 * (db/migrate-cli.ts does after the migrations; tenant-keys-cli.ts by hand).
 */

/** What one run of the re-wrap did: keys moved, keys left because no service opened them, and where they went. */
export interface RewrapResult {
  /** Keys now wrapped by the preferred service. */
  rewrapped: number;
  /** Keys no service of the settings opens (left as they are, named in the log). */
  unreadable: number;
  /** Where they went. */
  to: TenantKeySource;
}

interface Row {
  id: string;
  tenantId: string;
  wrapSource: TenantKeySource;
  wrapRef: string | null;
  wrappedKey: Buffer;
}

/** Re-wraps in batches of `batch` rows until none is left elsewhere. */
export async function rewrapTenantKeys(
  sql: Sql,
  wrapping: TenantWrapping,
  /** `tenantId`: one organisation's keys only (tests, a single organisation by hand); every one's otherwise. */
  opts: { batch?: number; tenantId?: string; log?: { warn(obj: unknown, msg?: string): void } } = {},
): Promise<RewrapResult> {
  const { preferred } = wrapping;
  const batch = opts.batch ?? 100;
  const result: RewrapResult = { rewrapped: 0, unreadable: 0, to: preferred.source };
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const rows = await sql<Row[]>`
      select id, tenant_id, wrap_source, wrap_ref, wrapped_key from tenant_keys
      where provider = 'platform' and status <> 'destroyed' and wrapped_key is not null and id > ${after}::uuid
        ${opts.tenantId ? sql`and tenant_id = ${opts.tenantId}::uuid` : sql``}
        and (wrap_source, coalesce(wrap_ref, '')) is distinct from (${preferred.source}, ${preferred.ref ?? ""})
      order by id limit ${batch}`;
    if (!rows.length) return result;
    for (const row of rows) {
      if (await rewrapOne(sql, wrapping, row, opts.log)) result.rewrapped++;
      else result.unreadable++;
    }
    after = rows[rows.length - 1]!.id;
  }
}

/** One key: opened, wrapped anew, proven to open again, written while unchanged. False when it can't be opened. */
async function rewrapOne(
  sql: Sql,
  wrapping: TenantWrapping,
  row: Row,
  log?: { warn(obj: unknown, msg?: string): void },
): Promise<boolean> {
  const from = wrapperFor(wrapping, row);
  const { preferred } = wrapping;
  try {
    if (!from) throw new Error(`wrapped by ${row.wrapSource} ${row.wrapRef ?? ""}, which the settings don't name`);
    const key = await from.unwrap(row.wrappedKey, row.tenantId);
    const again = await preferred.wrap(key, row.tenantId);
    if (!(await preferred.unwrap(again, row.tenantId)).equals(key))
      throw new Error("the key service did not give back the same key");
    await sql`
      update tenant_keys set wrapped_key = ${again}, wrap_source = ${preferred.source}, wrap_ref = ${preferred.ref}, rewrapped_at = now()
      where id = ${row.id} and wrapped_key = ${row.wrappedKey} and status <> 'destroyed'`;
    return true;
  } catch (err) {
    log?.warn({ tenantKey: row.id, err: (err as Error).message }, "a tenant key could not be wrapped anew");
    return false;
  }
}

/** One line for the update's log. */
export function describeRewrap(r: RewrapResult): string {
  const moved = `tenant keys: ${r.rewrapped} wrapped anew by ${r.to === "okms" ? "OVHcloud's KMS" : "the master key"}`;
  return r.unreadable
    ? `${moved}; !! ${r.unreadable} could not be opened (left as they are; run dist/crypto/tenant-keys-cli.js again)`
    : moved;
}
