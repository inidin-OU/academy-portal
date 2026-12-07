/**
 * AI providers (ADR 0109, roles in ADR 0110), for the platform (scope null) and every organisation
 * (scope: its id). A provider (connection) has a key and a model per role; tasks are given
 * providers in order. An organisation's rows are read and written through row-level security,
 * the platform's through the owner connection, which organisations never reach.
 *
 * The store is in parts under connections/ (rows, task settings, the set-up view, the one-step
 * set-up and the router's chains); this file sets a provider's model and the one-step provider,
 * and exports the whole store.
 */
import { aiRoleKind, type AiModelRole, type AiVendor } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { AI_KEY_FIELD, AiKeys } from "./keys.js";
import { at, type AiScope } from "./scope-tables.js";
import {
  dropIfUnused,
  primary,
  PRIMARY_SUFFIX,
  primaryPurpose,
  primaryRole,
  type Primary,
  type PrimaryKind,
} from "./connections/primary.js";
import { insertConnection } from "./connections/providers.js";
import { scopeIs } from "./connections/shared.js";
import { routes, saveRoutes } from "./connections/tasks.js";
import { VENDOR_NAMES } from "./connections/vendors.js";

export type { AiScope };
export { AI_KEY_FIELD, AiKeys };
export { inScope } from "./connections/shared.js";
export type { ConnectionRow, ModelRow } from "./connections/shared.js";
export {
  chatVendor,
  EMBEDDINGS_BASE,
  embeddingsVendor,
  embedsWith,
  serverBase,
  VENDOR_NAMES,
} from "./connections/vendors.js";
export { connection, connections, freeName, insertConnection, models, removeModel } from "./connections/providers.js";
export {
  routes,
  saveRoutes,
  saveScopeSettings,
  saveTaskEfforts,
  scopeSettings,
  taskEfforts,
} from "./connections/tasks.js";
export { setupView } from "./connections/setup-view.js";
export { checkRoutes, modelFor, serves } from "./connections/serving.js";
export { primary, primaryPurpose, removePrimary } from "./connections/primary.js";
export type { Primary, PrimaryKind } from "./connections/primary.js";
export { chainFor, loadScopeChains } from "./connections/chains.js";
export type { ChainLink, ProviderLink, ScopeChains } from "./connections/chains.js";

/** A model for a role, with its prices and (speech output) its voice where they are given. */
export interface ModelChoice {
  role: AiModelRole;
  model: string;
  prices?: { input: number | null; output: number | null; cacheRead?: number | null; cacheWrite?: number | null };
  voice?: string;
}

/**
 * Sets a provider's model for a role: a new model name replaces the old one (its prices go with it
 * unless new ones are given), the same name only takes new prices. A speech output model keeps its
 * voice unless a new one is given.
 */
export async function setModel(tx: Tx, scope: AiScope, connectionId: string, choice: ModelChoice): Promise<string> {
  const { role, model, prices, voice } = choice;
  const priced = prices !== undefined;
  const [row] = await tx<{ id: string }[]>`
    insert into ${at(tx, scope, "ai_models")} (connection_id, tenant_id, kind, role, model, input_price, output_price, cache_read_price, cache_write_price, voice)
    values (${connectionId}, ${scope}, ${aiRoleKind(role)}, ${role}, ${model}, ${prices?.input ?? null}, ${prices?.output ?? null}, ${prices?.cacheRead ?? null}, ${prices?.cacheWrite ?? null},
            ${role === "speech" ? (voice ?? null) : null})
    on conflict (connection_id, role) do update set
      model = excluded.model,
      voice = coalesce(excluded.voice, ai_models.voice),
      input_price = case when ${priced}::boolean then excluded.input_price when ai_models.model = excluded.model then ai_models.input_price end,
      output_price = case when ${priced}::boolean then excluded.output_price when ai_models.model = excluded.model then ai_models.output_price end,
      cache_read_price = case when ${prices?.cacheRead !== undefined}::boolean then ${prices?.cacheRead ?? null}::numeric when ai_models.model = excluded.model then ai_models.cache_read_price end,
      cache_write_price = case when ${prices?.cacheWrite !== undefined}::boolean then ${prices?.cacheWrite ?? null}::numeric when ai_models.model = excluded.model then ai_models.cache_write_price end
    returning id
  `;
  return row!.id;
}

/** The one-step provider: vendor, key, address and model, and who sets it. */
export interface PrimaryChange {
  vendor: AiVendor;
  apiKey: string | null;
  keyHint: string | null;
  endpoint: string | null;
  model: string;
  accountName?: string | null;
  name?: string;
  by: string | null;
}

/**
 * Sets the provider that serves the default task (or the embeddings, or the transcripts) first, as the one-step API
 * does: the provider of the same vendor and address gets the new key (or keeps its key) and the
 * model for the role, and takes first place. A provider replaced this way goes when no task uses
 * it any more.
 */
export async function setPrimary(
  tx: Tx,
  scope: AiScope,
  keys: AiKeys,
  kind: PrimaryKind,
  s: PrimaryChange,
): Promise<Primary> {
  const { by } = s;
  const before = await primary(tx, scope, kind);
  const [same] = await tx<{ id: string }[]>`
    select id from ${at(tx, scope, "ai_connections")} where ${scopeIs(tx, scope)} and vendor = ${s.vendor} and endpoint is not distinct from ${s.endpoint}
    order by (id = ${before?.connection.id ?? null}) desc nulls last, created_at limit 1
  `;
  let connectionId: string;
  if (same) {
    connectionId = same.id;
    const sealed = s.apiKey ? await keys.seal(tx, scope, s.apiKey) : null;
    await tx`
      update ${at(tx, scope, "ai_connections")} set api_key = ${sealed}, key_hint = ${s.keyHint}, account_name = ${s.accountName ?? null}, checked_at = now(), check_error = null,
        updated_by = ${by}, updated_at = now()
      where id = ${connectionId}
    `;
  } else {
    const name =
      s.name ?? (s.vendor === "compatible" && s.endpoint ? new URL(s.endpoint).host : VENDOR_NAMES[s.vendor]);
    connectionId = await insertConnection(
      tx,
      scope,
      keys,
      {
        name: `${name}${PRIMARY_SUFFIX[kind]}`,
        vendor: s.vendor,
        apiKey: s.apiKey,
        keyHint: s.keyHint,
        endpoint: s.endpoint,
        accountName: s.accountName,
      },
      by,
    );
  }
  await setModel(tx, scope, connectionId, { role: primaryRole(kind), model: s.model });
  const purpose = primaryPurpose(kind);
  const current = (await routes(tx, scope))[purpose] ?? [];
  await saveRoutes(
    tx,
    scope,
    { [purpose]: [connectionId, ...current.filter((id) => id !== connectionId && id !== before?.connection.id)] },
    false,
  );
  if (before && before.connection.id !== connectionId) await dropIfUnused(tx, scope, before.connection.id);
  return (await primary(tx, scope, kind))!;
}
