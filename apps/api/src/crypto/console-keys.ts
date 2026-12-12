// The admin console's own key: moving the secrets it manages between the master key and its key, both ways.
import type { Sql } from "../db/client.js";
import { Keyring } from "./keyring.js";
import { LocalKms, isConsoleSealed, open, openConsole, seal, sealConsole } from "./kms.js";
import type { OkmsConnection } from "./okms.js";
import { tenantWrapping } from "./tenant-wrap.js";

/*
 * The admin console's own key (ADR 0442): what it manages is sealed with CONSOLE_KMS_KEY, not with the
 * portal's master key. `rekey` moves what was sealed with the master key before (a server of an older
 * release, an imported database) to the console's key, and fills in the sellers' copy for the
 * console; `back` undoes both, for a rollback to a release that doesn't know the console's key.
 * Both are idempotent and run as the role that owns the schema (every organisation's rows).
 *
 * A table is found where the connection's search path has it: the portal's own schema, or the
 * console's `platform` once the operator's tables moved there (ADRs 0449, 0459). Past that move the
 * portal's role may only read most of those columns (the console owns them): a value it can't write
 * is counted as `unwritable` and left for the console's own run, never an error that stops a migration.
 */

/** A column of sealed values the console manages: bytea, or base64 in text. */
export interface ConsoleColumn {
  table: string;
  column: string;
  encoding: "bytea" | "base64";
  /** Only these rows: the platform's own (an organisation's are sealed with its own data key). */
  platformRowsOnly?: boolean;
  /** Only the table of this schema (where a table of the same name is the portal's: the platform's AI, ADR 0467). */
  schema?: string;
}

/** Every column the console seals or opens (its org-audit.ts sealSecret/openSecret callers). */
export const CONSOLE_COLUMNS: ConsoleColumn[] = [
  // The platform's AI and knowledge providers are the console's own tables (ADR 0467); the platform's old rows in the
  // portal's tables of the same names went with migration 0508.
  { schema: "platform", table: "ai_connections", column: "api_key", encoding: "base64" },
  { schema: "platform", table: "knowledge_providers", column: "secret", encoding: "base64" },
  { table: "search_connections", column: "api_key", encoding: "base64", platformRowsOnly: true },
  { table: "commons_api_sources", column: "api_key", encoding: "bytea" },
  { table: "platform_stripe", column: "secret_key", encoding: "bytea" },
  { table: "platform_stripe", column: "webhook_secret", encoding: "bytea" },
  { table: "platform_stripe", column: "connect_webhook_secret", encoding: "bytea" },
  { table: "platform_mollie", column: "api_key", encoding: "bytea" },
  { table: "platform_mollie", column: "client_secret", encoding: "bytea" },
  { table: "platform_adyen", column: "checkout_key", encoding: "bytea" },
  { table: "platform_adyen", column: "platform_key", encoding: "bytea" },
  { table: "platform_adyen", column: "lem_key", encoding: "bytea" },
  { table: "platform_adyen", column: "hmac_key", encoding: "bytea" },
  { table: "platform_adyen", column: "platform_hmac_key", encoding: "bytea" },
  { table: "platform_mangopay", column: "api_key", encoding: "bytea" },
  { table: "platform_viva", column: "api_key", encoding: "bytea" },
  { table: "platform_viva", column: "client_secret", encoding: "bytea" },
  { table: "platform_viva", column: "isv_client_secret", encoding: "bytea" },
  { table: "platform_viva", column: "reseller_key", encoding: "bytea" },
  { table: "platform_deepl", column: "api_key", encoding: "bytea" },
  // The key of a review model the platform runs for an organisation (ADR 0486): the console's, not the organisation's.
  { table: "knowledge_review_managed", column: "api_key", encoding: "base64" },
  // The RTC targets' secrets (ADR 0477): LiveKit's API secret, the TURN server's, an ICE entry's credential.
  { schema: "platform", table: "rtc_targets", column: "secret", encoding: "bytea" },
  { table: "platform_mail_relay", column: "password", encoding: "bytea" },
  { table: "platform_proxies", column: "proxy_url", encoding: "bytea" },
  { table: "platform_slack", column: "client_secret", encoding: "bytea" },
  { table: "platform_slack", column: "signing_secret", encoding: "bytea" },
  { table: "platform_content_credentials_settings", column: "okms_client_key", encoding: "bytea" },
  { table: "platform_content_credentials_settings", column: "tsa_header", encoding: "bytea" },
  { table: "platform_conversations", column: "subject", encoding: "bytea" },
  { table: "platform_announcements", column: "subject", encoding: "bytea" },
  { table: "platform_messages", column: "body", encoding: "bytea" },
];

export interface RekeyResult {
  /** Values moved, per `table.column`. */
  moved: Record<string, number>;
  /** Values that neither key opens (sealed elsewhere): left as they are. */
  unreadable: Record<string, number>;
  /** Values to move in a column this role may not write (the console's tables): left as they are. */
  unwritable: Record<string, number>;
  /** Sellers whose copy for the console was written (rekey) or removed (back). */
  sellers: number;
}

const name = (c: ConsoleColumn) => `${c.schema ? `${c.schema}.` : ""}${c.table}.${c.column}`;

/**
 * Where the column is: the first schema of the search path that has the table (`public` before the
 * operator's tables moved, `platform` after), and whether this role may update it. Null when no
 * schema of the path has it. Read from the catalog: it lists a column whatever the role may do with it.
 */
async function locate(sql: Sql, c: ConsoleColumn): Promise<{ schema: string; writable: boolean } | null> {
  const [r] = await sql<{ schema: string; writable: boolean }[]>`
    select n.nspname as schema, has_column_privilege(cl.oid, a.attnum, 'update') as writable
    from pg_class cl join pg_namespace n on n.oid = cl.relnamespace
    join pg_attribute a on a.attrelid = cl.oid and a.attname = ${c.column} and a.attnum > 0 and not a.attisdropped
    where cl.relname = ${c.table} and cl.relkind in ('r', 'p') and ${c.schema ? sql`n.nspname = ${c.schema}` : sql`n.nspname = any (current_schemas(false))`}
    order by array_position(current_schemas(false), n.nspname) limit 1`;
  return r ?? null;
}

/**
 * One sealed value in the other direction: the new bytes, null when it is as wanted already, or "unreadable"
 * when neither key opens it.
 */
function moveSealed(
  sealed: Buffer,
  keys: { masterKey: Buffer; consoleKey: Buffer },
  direction: "rekey" | "back",
): Buffer | null | "unreadable" {
  const wanted = direction === "rekey" ? !isConsoleSealed(sealed) : isConsoleSealed(sealed);
  if (!wanted) return null;
  try {
    return direction === "rekey"
      ? sealConsole(keys.consoleKey, open(keys.masterKey, sealed, "secret").toString("utf8"))
      : seal(keys.masterKey, Buffer.from(openConsole(keys.consoleKey, sealed), "utf8"), "secret");
  } catch {
    return "unreadable";
  }
}

/**
 * Moves the console's columns to its key (`rekey`) or back to the master key (`back`). Each value is
 * replaced where it still holds what was read, so a value changed meanwhile is left to the next run.
 */
export async function rekeyConsoleSecrets(
  sql: Sql,
  /** `tenantOkms`: the KMS that wraps the organisations' data keys (TENANT_KEY_SOURCE=okms, ADR 0618), for the sellers' copy. */
  keys: { masterKey: Buffer; consoleKey: Buffer; tenantOkms?: OkmsConnection | null },
  direction: "rekey" | "back",
  /** The columns to look at: all of the console's, unless a test names its own. */
  columns: ConsoleColumn[] = CONSOLE_COLUMNS,
): Promise<RekeyResult> {
  if (keys.masterKey.equals(keys.consoleKey)) throw new Error("the console's key must differ from the master key");
  const result: RekeyResult = { moved: {}, unreadable: {}, unwritable: {}, sellers: 0 };
  for (const c of columns) {
    const at = await locate(sql, c);
    if (!at) continue;
    const table = sql(`${at.schema}.${c.table}`);
    const where = c.platformRowsOnly ? sql`and tenant_id is null` : sql``;
    const rows = await sql<
      { v: Buffer | string }[]
    >`select distinct ${sql(c.column)} as v from ${table} where ${sql(c.column)} is not null ${where}`;
    let moved = 0;
    let unreadable = 0;
    let unwritable = 0;
    for (const { v } of rows) {
      const sealed = c.encoding === "bytea" ? (v as Buffer) : Buffer.from(v as string, "base64");
      const step = moveSealed(sealed, keys, direction);
      if (step === "unreadable") unreadable++;
      const next = step === "unreadable" ? null : step;
      if (!next) continue;
      if (!at.writable) {
        // The console's table, which this role may read only: the console's own run moves it.
        unwritable++;
        continue;
      }
      const value = c.encoding === "bytea" ? next : next.toString("base64");
      const r = await sql`update ${table} set ${sql(c.column)} = ${value} where ${sql(c.column)} = ${v} ${where}`;
      moved += r.count;
    }
    if (moved) result.moved[name(c)] = moved;
    if (unreadable) result.unreadable[name(c)] = unreadable;
    if (unwritable) result.unwritable[name(c)] = unwritable;
  }
  result.sellers = await (direction === "rekey" ? fillSellerCopies(sql, keys) : dropSellerCopies(sql));
  return result;
}

/** The sellers' copy for the console (migration 0484), where it is missing and the data key is the platform's. */
async function fillSellerCopies(
  sql: Sql,
  keys: { masterKey: Buffer; consoleKey: Buffer; tenantOkms?: OkmsConnection | null },
): Promise<number> {
  const [has] = await sql<{ ok: boolean }[]>`
    select exists (select from information_schema.columns where table_schema = current_schema() and table_name = 'marketplace_sellers' and column_name = 'iban_platform') as ok`;
  if (!has!.ok) return 0;
  const kms = new LocalKms(keys.masterKey, keys.consoleKey);
  const keyring = new Keyring(kms, tenantWrapping(kms, keys.tenantOkms ?? null));
  const sellers = await sql<{ tenantId: string; taxNumber: string | null; iban: string | null }[]>`
    select s.tenant_id, s.tax_number, s.iban from marketplace_sellers s
    where ((s.tax_number is not null and s.tax_number_platform is null) or (s.iban is not null and s.iban_platform is null))
      and exists (select from tenant_keys k where k.tenant_id = s.tenant_id and k.status = 'active' and k.provider = 'platform')`;
  let n = 0;
  for (const s of sellers) {
    try {
      await sql.begin(async (tx) => {
        const copy = async (field: string, value: string | null) =>
          value ? sealConsole(keys.consoleKey, await keyring.decrypt(tx, s.tenantId, field, value)) : null;
        const tax = await copy("marketplace_sellers.tax_number", s.taxNumber);
        const iban = await copy("marketplace_sellers.iban", s.iban);
        // Only while the values are still those read: a save meanwhile wrote its own copy.
        const r = await tx`
          update marketplace_sellers set tax_number_platform = ${tax}, iban_platform = ${iban}
          where tenant_id = ${s.tenantId} and tax_number is not distinct from ${s.taxNumber} and iban is not distinct from ${s.iban}`;
        n += r.count;
      });
    } catch {
      // A key that was destroyed or can't be opened: no copy; the console says so for this seller.
    }
  }
  return n;
}

async function dropSellerCopies(sql: Sql): Promise<number> {
  const [has] = await sql<{ ok: boolean }[]>`
    select exists (select from information_schema.columns where table_schema = current_schema() and table_name = 'marketplace_sellers' and column_name = 'iban_platform') as ok`;
  if (!has!.ok) return 0;
  const r =
    await sql`update marketplace_sellers set tax_number_platform = null, iban_platform = null where tax_number_platform is not null or iban_platform is not null`;
  return r.count;
}

/** One line for the log: counts only, never a value. */
export function describeRekey(direction: "rekey" | "back", r: RekeyResult): string {
  const moved =
    Object.entries(r.moved)
      .map(([k, n]) => `${k} ${n}`)
      .join(", ") || "nothing";
  const left = Object.entries(r.unreadable)
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
  const closed = Object.entries(r.unwritable)
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
  return `console keys (${direction}): moved ${moved}; sellers ${r.sellers}${left ? `; not opened (left as they are): ${left}` : ""}${closed ? `; in the console's tables, which this role may not write (left to the console): ${closed}` : ""}`;
}
