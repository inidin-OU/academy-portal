/**
 * What serves a task, for the router: the scope's providers per task loaded with their keys opened,
 * and the chain of models a task runs through.
 */
import {
  aiPurposeSource,
  AI_PURPOSE_ROLE,
  AI_SINGLE_PROVIDER,
  aiPurposeKind,
  aiPurposes,
  type AiChatRole,
  type AiEffort,
  type AiModelRole,
  type AiPurpose,
  type AiVendor,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import type { AiKeys } from "../keys.js";
import { at, type AiScope } from "../scope-tables.js";
import { spentThisMonth } from "../spent.js";
import { modelFor } from "./serving.js";
import { inScope, num, type ModelRow } from "./shared.js";
import { scopeSettings, taskEfforts } from "./tasks.js";

/** One model that can serve a task, with its provider's opened key, its prices and its budget state. */
export interface ChainLink {
  modelId: string;
  connectionId: string;
  vendor: AiVendor;
  apiKey: string | null;
  endpoint: string | null;
  model: string;
  inputPrice: number | null;
  outputPrice: number | null;
  /** Cached input, read and written (ADR 0418); null: the provider's usual share of the input price. */
  cacheReadPrice: number | null;
  cacheWritePrice: number | null;
  /** Speech output: the voice it reads with. */
  voice: string | null;
  /**
   * How hard it thinks for this task (ADR 0416): the task's own effort, else the model's; null: the
   * platform default. A call's own hint in the code goes above it.
   */
  effort: AiEffort | null;
  /** Over its provider's monthly budget: used only when nothing else is left. */
  overBudget: boolean;
}

/** A provider of a task as loaded for the router: its opened key, its budget state and all its models. */
export interface ProviderLink {
  connectionId: string;
  vendor: AiVendor;
  apiKey: string | null;
  endpoint: string | null;
  overBudget: boolean;
  models: {
    id: string;
    role: AiModelRole;
    model: string;
    inputPrice: number | null;
    outputPrice: number | null;
    cacheReadPrice: number | null;
    cacheWritePrice: number | null;
    voice: string | null;
    effort: AiEffort | null;
  }[];
}

/** Everything that serves a scope's tasks, as loadScopeChains loads it for the router. */
export interface ScopeChains {
  enabled: boolean;
  /** The providers of each task, in order, with their models and keys opened. */
  byPurpose: Partial<Record<AiPurpose, ProviderLink[]>>;
  /** Each task's own effort (ADR 0416); left out where its models' own applies. */
  efforts?: Partial<Record<AiPurpose, AiEffort>>;
}

/**
 * Everything that serves the scope's tasks, keys opened, in order; ai/chains.ts loadChains asks for
 * the console first.
 */
export async function loadScopeChains(sql: Sql, keys: AiKeys, scope: AiScope): Promise<ScopeChains> {
  return inScope(sql, scope, async (tx) => {
    const settings = await scopeSettings(tx, scope);
    const efforts = await taskEfforts(tx, scope);
    const rows = await tx<
      {
        purpose: AiPurpose;
        connectionId: string;
        vendor: AiVendor;
        apiKey: string | null;
        endpoint: string | null;
        budget: string | null;
      }[]
    >`
      select r.purpose, c.id as connection_id, c.vendor, c.api_key, c.endpoint, c.monthly_budget_eur as budget
      from ${at(tx, scope, "ai_task_routes")} r join ${at(tx, scope, "ai_connections")} c on c.id = r.connection_id
      where ${scope ? tx`r.tenant_id = ${scope}` : tx`r.tenant_id is null`}
      order by r.purpose, r.position
    `;
    const ids = [...new Set(rows.map((r) => r.connectionId))];
    const mods = ids.length
      ? await tx<
          ModelRow[]
        >`select id, connection_id, kind, role, model, input_price, output_price, voice, effort, cache_read_price, cache_write_price from ${at(tx, scope, "ai_models")} where connection_id = any(${ids}::uuid[])`
      : [];
    // A saved Mistral voice whose person revoked their consent no longer reads (ADR 0315):
    // the provider's default does.
    if (scope && mods.some((m) => m.voice)) {
      const revoked = new Set(
        (
          await tx<{ externalId: string }[]>`
        select external_id from likeness_consent_items where provider = 'mistral' and kind = 'voice'
        group by external_id having not bool_or(active)`
        ).map((r) => r.externalId),
      );
      for (const m of mods) if (m.voice && revoked.has(m.voice)) m.voice = null;
    }
    const spent = await spentThisMonth(
      tx,
      [...new Set(rows.filter((r) => r.budget !== null).map((r) => r.connectionId))],
      scope,
    );
    const opened = new Map<string, string | null>();
    const byPurpose: ScopeChains["byPurpose"] = {};
    for (const r of rows) {
      if (!(aiPurposes as readonly string[]).includes(r.purpose)) continue;
      if (!opened.has(r.connectionId))
        opened.set(r.connectionId, r.apiKey ? await keys.open(tx, scope, r.apiKey) : null);
      (byPurpose[r.purpose] ??= []).push({
        connectionId: r.connectionId,
        vendor: r.vendor,
        apiKey: opened.get(r.connectionId) ?? null,
        endpoint: r.endpoint,
        overBudget: r.budget !== null && (spent.get(r.connectionId) ?? 0) >= Number(r.budget),
        models: mods
          .filter((m) => m.connectionId === r.connectionId)
          .map((m) => ({
            id: m.id,
            role: m.role,
            model: m.model,
            inputPrice: num(m.inputPrice),
            outputPrice: num(m.outputPrice),
            cacheReadPrice: num(m.cacheReadPrice),
            cacheWritePrice: num(m.cacheWritePrice),
            voice: m.voice,
            effort: m.kind === "chat" ? m.effort : null,
          })),
      });
    }
    return { enabled: settings.enabled, byPurpose, efforts };
  });
}

/**
 * The models for a task: from its own providers, else those of the task it defaults to (the text
 * tasks the default's), each provider giving the model of the role the task needs (or, for text, a
 * stand-in). Embeddings and narration keep to their first provider. `role` asks a text task for another
 * text role than its own (the workplace lab's agent names one per call, ADR 0550).
 */
export function chainFor(chains: ScopeChains, purpose: AiPurpose, role?: AiChatRole): ChainLink[] {
  // Its own providers, else its default's, and so on up the defaults (ADR 0197).
  const source = aiPurposeSource(purpose, (p) => !!chains.byPurpose[p]?.length);
  const providers = source ? chains.byPurpose[source]! : [];
  const links: ChainLink[] = [];
  for (const p of providers) {
    const m = modelFor(p.models, role ?? AI_PURPOSE_ROLE[purpose]);
    if (!m) continue;
    links.push({
      modelId: m.id,
      connectionId: p.connectionId,
      vendor: p.vendor,
      apiKey: p.apiKey,
      endpoint: p.endpoint,
      model: m.model,
      inputPrice: m.inputPrice,
      outputPrice: m.outputPrice,
      cacheReadPrice: m.cacheReadPrice,
      cacheWritePrice: m.cacheWritePrice,
      voice: m.voice,
      effort: aiPurposeKind(purpose) === "chat" ? (chains.efforts?.[purpose] ?? m.effort ?? null) : null,
      overBudget: p.overBudget,
    });
  }
  return AI_SINGLE_PROVIDER.includes(purpose) ? links.slice(0, 1) : links;
}
