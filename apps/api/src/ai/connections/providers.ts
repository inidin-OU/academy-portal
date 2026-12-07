/**
 * The scope's providers and their models as rows: reading them, adding a provider with its key
 * sealed, and removing a model. Every query keeps to the scope's own table and rows.
 */
import type { AiModelRole, AiVendor } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import type { AiKeys } from "../keys.js";
import { at, type AiScope } from "../scope-tables.js";
import { scopeIs, type ConnectionRow, type ModelRow } from "./shared.js";

/** The scope's providers, oldest first, with their keys still sealed. */
export async function connections(tx: Tx, scope: AiScope): Promise<ConnectionRow[]> {
  return tx<ConnectionRow[]>`
    select id, name, vendor, api_key, key_hint, endpoint, account_name, monthly_budget_eur, checked_at, check_error, updated_at
    from ${at(tx, scope, "ai_connections")} where ${scopeIs(tx, scope)} order by created_at, name
  `;
}

/** One provider of the scope, key still sealed; undefined when the id is not one of the scope's. */
export async function connection(tx: Tx, scope: AiScope, id: string): Promise<ConnectionRow | undefined> {
  const [row] = await tx<ConnectionRow[]>`
    select id, name, vendor, api_key, key_hint, endpoint, account_name, monthly_budget_eur, checked_at, check_error, updated_at
    from ${at(tx, scope, "ai_connections")} where id = ${id} and ${scopeIs(tx, scope)}
  `;
  return row;
}

/** The models of all the scope's providers, oldest first. */
export async function models(tx: Tx, scope: AiScope): Promise<ModelRow[]> {
  return tx<ModelRow[]>`
    select id, connection_id, kind, role, model, input_price, output_price, voice, effort, cache_read_price, cache_write_price
    from ${at(tx, scope, "ai_models")} where ${scopeIs(tx, scope)} order by created_at, model
  `;
}

/** A name not yet taken in the scope: the wish, else the wish with a number. */
export async function freeName(tx: Tx, scope: AiScope, wish: string, except?: string): Promise<string> {
  const taken = new Set(
    (
      await tx<
        { name: string }[]
      >`select name from ${at(tx, scope, "ai_connections")} where ${scopeIs(tx, scope)} and id is distinct from ${except ?? null}`
    ).map((r) => r.name.toLowerCase()),
  );
  if (!taken.has(wish.toLowerCase())) return wish;
  for (let n = 2; ; n++) if (!taken.has(`${wish} ${n}`.toLowerCase())) return `${wish} ${n}`;
}

/**
 * Adds a provider to the scope under a name not yet taken, its key sealed with the scope's key,
 * and gives the scope its settings row when it has none. Returns the new provider's id.
 */
export async function insertConnection(
  tx: Tx,
  scope: AiScope,
  keys: AiKeys,
  c: {
    name: string;
    vendor: AiVendor;
    apiKey: string | null;
    keyHint: string | null;
    endpoint: string | null;
    accountName?: string | null;
    monthlyBudget?: number | null;
  },
  by: string | null,
): Promise<string> {
  const sealed = c.apiKey ? await keys.seal(tx, scope, c.apiKey) : null;
  const [row] = await tx<{ id: string }[]>`
    insert into ${at(tx, scope, "ai_connections")} (tenant_id, name, vendor, api_key, key_hint, endpoint, account_name, monthly_budget_eur, checked_at, updated_by)
    values (${scope}, ${await freeName(tx, scope, c.name)}, ${c.vendor}, ${sealed}, ${c.keyHint}, ${c.endpoint}, ${c.accountName ?? null}, ${c.monthlyBudget ?? null}, now(), ${by})
    returning id
  `;
  await ensureScopeSettings(tx, scope, by);
  return row!.id;
}

async function ensureScopeSettings(tx: Tx, scope: AiScope, by: string | null): Promise<void> {
  const [hit] = await tx`select 1 from ${at(tx, scope, "ai_scope_settings")} where ${scopeIs(tx, scope)}`;
  if (!hit)
    await tx`insert into ${at(tx, scope, "ai_scope_settings")} (tenant_id, enabled, updated_by) values (${scope}, ${scope !== null}, ${by})`;
}

/** Removes a provider's model for a role; the provider stays. */
export async function removeModel(tx: Tx, scope: AiScope, connectionId: string, role: AiModelRole): Promise<void> {
  await tx`delete from ${at(tx, scope, "ai_models")} where connection_id = ${connectionId} and role = ${role}`;
}
