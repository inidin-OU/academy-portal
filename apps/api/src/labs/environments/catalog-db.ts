import { createHash } from "node:crypto";
import type { EnvResourceClass } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { CODE_CATALOG, currentCatalog, useCatalog, type EnvBase, type EnvBlock, type EnvCatalog } from "./catalog.js";

/**
 * The environments' catalogue in the console's tables (ADR 0493, step K4c; the console's migration
 * 0033): `lab_env_catalog` is what the platform offers now, kept in the console; the update writes the
 * starting stock of catalog.ts into `lab_env_catalog_templates` and each entry the catalogue never had
 * into it, once. A newer template is an offer the console shows; an update never changes an entry.
 *
 * The running system works with what it last read (catalog.ts currentCatalog), read again here at most
 * every 30 seconds by the steps that make or check an environment.
 */

export type EntryKind = "base" | "block" | "resource" | "alias";
export interface CatalogEntry {
  kind: EntryKind;
  key: string;
  /** The catalogue's order: blocks are applied in it, so it is part of an image's hash. */
  position: number;
  data: unknown;
}

const RESOURCES: EnvResourceClass[] = ["S", "M", "L"];
const REREAD_MS = 30_000;
let readAt = 0;

/** The starting stock as entries, in the catalogue's order. */
export function catalogTemplates(cat: EnvCatalog = CODE_CATALOG): (CatalogEntry & { hash: string })[] {
  const entries: CatalogEntry[] = [
    ...cat.bases.map((b, i) => ({ kind: "base" as const, key: b.key, position: i, data: b })),
    ...cat.blocks.map((b, i) => ({ kind: "block" as const, key: b.key, position: i, data: b })),
    ...RESOURCES.map((k, i) => ({ kind: "resource" as const, key: k, position: i, data: cat.resources[k] })),
    ...Object.entries(cat.renamed).map(([from, to], i) => ({
      kind: "alias" as const,
      key: from,
      position: i,
      data: { to },
    })),
  ];
  return entries.map((e) => ({
    ...e,
    hash: createHash("sha256").update(JSON.stringify(e.data)).digest("hex").slice(0, 16),
  }));
}

const isBase = (d: unknown): d is EnvBase =>
  !!d && typeof d === "object" && typeof (d as EnvBase).key === "string" && typeof (d as EnvBase).from === "string";
const isBlock = (d: unknown): d is EnvBlock =>
  !!d &&
  typeof d === "object" &&
  typeof (d as EnvBlock).key === "string" &&
  Array.isArray((d as EnvBlock).bases) &&
  typeof (d as EnvBlock).recipe === "object";

/** The catalogue from its entries; a resource class the entries lack keeps the stock's sizes. */
export function catalogOf(entries: CatalogEntry[]): EnvCatalog {
  const of = (kind: EntryKind) =>
    entries.filter((e) => e.kind === kind).sort((a, b) => a.position - b.position || a.key.localeCompare(b.key));
  const resources = { ...CODE_CATALOG.resources };
  for (const e of of("resource"))
    if (RESOURCES.includes(e.key as EnvResourceClass)) resources[e.key as EnvResourceClass] = e.data as never;
  return {
    bases: of("base")
      .map((e) => e.data)
      .filter(isBase),
    blocks: of("block")
      .map((e) => e.data)
      .filter(isBlock),
    resources,
    renamed: Object.fromEntries(
      of("alias").flatMap((e) =>
        typeof (e.data as { to?: unknown }).to === "string" ? [[e.key, (e.data as { to: string }).to]] : [],
      ),
    ),
  };
}

/** Whether the console made the catalogue's tables. */
async function tables(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ there: boolean }[]>`select to_regclass('lab_env_catalog') is not null as there`;
  return !!row?.there;
}

/**
 * Reads the catalogue from the console's tables (again after 30 seconds, or now with `fresh`) and makes
 * it the one the system works with. Without the tables, or before the update wrote any base, the stock.
 */
export async function loadCatalog(sql: Sql, fresh = false): Promise<EnvCatalog> {
  if (!fresh && Date.now() - readAt < REREAD_MS) return currentCatalog();
  readAt = Date.now();
  let cat = CODE_CATALOG;
  if (await tables(sql)) {
    // As text, parsed here: the entries' JSON as written, its keys in their order.
    const rows = await sql<(Omit<CatalogEntry, "data"> & { data: string })[]>`
      select kind, key, position, data::text as data from lab_env_catalog where archived_at is null`;
    if (rows.some((r) => r.kind === "base"))
      cat = catalogOf(rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown })));
  }
  useCatalog(cat);
  return cat;
}

/**
 * The update's step (lab-templates-cli.ts): the stock into the templates, and every entry the
 * catalogue never had into it, once. Entries the operator changed or archived stay as they are.
 */
export async function importCatalogTemplates(sql: Sql): Promise<{ templates: number; created: string[] }> {
  if (!(await tables(sql))) return { templates: 0, created: [] };
  const created: string[] = [];
  const templates = catalogTemplates();
  await sql.begin(async (tx) => {
    for (const t of templates) {
      await tx`
        insert into lab_env_catalog_templates (kind, key, position, data, hash, seen_at)
        values (${t.kind}, ${t.key}, ${t.position}, ${JSON.stringify(t.data)}::text::json, ${t.hash}, now())
        on conflict (kind, key) do update set position = excluded.position, data = excluded.data, hash = excluded.hash,
          seen_at = excluded.seen_at`;
      const rows = await tx`
        insert into lab_env_catalog (kind, key, position, data, template_hash)
        values (${t.kind}, ${t.key}, ${t.position}, ${JSON.stringify(t.data)}::text::json, ${t.hash})
        on conflict (kind, key) do nothing returning key`;
      if (rows.length) created.push(`${t.kind}:${t.key}`);
    }
    await tx`
      delete from lab_env_catalog_templates
      where not ((kind, key) in (select * from unnest(${templates.map((t) => t.kind)}::text[], ${templates.map((t) => t.key)}::text[])))`;
  });
  return { templates: templates.length, created };
}

/** Tests: read again at the next call. */
export const forgetCatalog = () => {
  readAt = 0;
};
