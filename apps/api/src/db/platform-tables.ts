import type { Sql, Tx } from "./client.js";

/**
 * The operator's tables, the admin console's in its schema `platform` (ADR 0449, decision 1). Neither app names
 * the schema: the portal's sessions look in `public, platform` (db/client.ts), so on an installation before the
 * move they are still found in `public`.
 */
export const PLATFORM_TABLES = [
  "platform_settings",
  "platform_operator",
  "platform_legal_texts",
  "legal_documents",
  "legal_document_texts",
  "platform_providers",
  "platform_mail_relay",
  "platform_content_credentials_settings",
  "pricing_plans",
  "pricing_costs",
  "premium_settings",
  "beta_codes",
  "maintenance_windows",
  "maintenance_notices",
  "maintenance_backups",
  "portal_deploys",
  "platform_jobs",
  "platform_audit_log",
  "lab_nodes",
  "lab_node_joins",
] as const;

/**
 * The operator's tables that are in `public` and in `platform` at once. The search path finds the copy in `public`
 * first, so the portal would read and write it while the console uses the other: the move (the console's
 * platform-move.sql) refuses such a pair, and an installation must never run on one. Read from the catalog,
 * which every role may see.
 */
export async function duplicatePlatformTables(sql: Sql | Tx): Promise<string[]> {
  const rows = await sql<{ name: string }[]>`
    select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'platform') and c.relkind in ('r', 'p') and c.relname = any(${[...PLATFORM_TABLES]})
    group by c.relname having count(distinct n.nspname) = 2 order by c.relname`;
  return rows.map((r) => r.name);
}

/** What /readyz and the start say about a pair: one warning naming the tables, or none. */
export async function platformTableWarnings(sql: Sql | Tx): Promise<string[]> {
  const both = await duplicatePlatformTables(sql);
  return both.length ? [`platform_tables_in_both_schemas: ${both.join(", ")}`] : [];
}
