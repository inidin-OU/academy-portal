/**
 * The scope's AI set-up as the settings page shows it: providers with their models, budgets and
 * the month's spending, and the tasks' providers and efforts. Keys appear only as their hints.
 */
import type { AiConnectionView, AiModelView, AiSetupView } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import type { AiScope } from "../scope-tables.js";
import { spentThisMonth } from "../spent.js";
import { connections, models } from "./providers.js";
import { num, type ModelRow } from "./shared.js";
import { routes, scopeSettings, taskEfforts } from "./tasks.js";

const modelView = (m: ModelRow): AiModelView => ({
  id: m.id,
  connectionId: m.connectionId,
  role: m.role,
  kind: m.kind,
  model: m.model,
  inputPrice: num(m.inputPrice),
  outputPrice: num(m.outputPrice),
  voice: m.voice,
  effort: m.kind === "chat" ? m.effort : null,
  cacheReadPrice: m.kind === "chat" ? num(m.cacheReadPrice) : null,
  cacheWritePrice: m.kind === "chat" ? num(m.cacheWritePrice) : null,
});

/** The scope's whole AI set-up for the settings page; an organisation's also says whether its protection mode is on. */
export async function setupView(tx: Tx, scope: AiScope): Promise<AiSetupView> {
  const [conns, mods, rts, efforts, settings, protection] = await Promise.all([
    connections(tx, scope),
    models(tx, scope),
    routes(tx, scope),
    taskEfforts(tx, scope),
    scopeSettings(tx, scope),
    // An organisation's protection mode keeps knowledge answers to their own providers (ADR 0513).
    scope ? tx<{ on: boolean }[]>`select knowledge_protection = 'on' as on from tenants where id = ${scope}` : [],
  ]);
  const ids = conns.map((c) => c.id);
  const spent = await spentThisMonth(tx, ids, scope);
  return {
    enabled: settings.enabled,
    connections: conns.map((c): AiConnectionView => ({
      id: c.id,
      name: c.name,
      vendor: c.vendor,
      keyHint: c.keyHint,
      endpoint: c.endpoint,
      monthlyBudget: num(c.monthlyBudgetEur),
      spentThisMonth: Math.round((spent.get(c.id) ?? 0) * 100) / 100,
      checkedAt: c.checkedAt?.toISOString() ?? null,
      checkError: c.checkError,
      updatedAt: c.updatedAt.toISOString(),
      models: Object.fromEntries(mods.filter((m) => m.connectionId === c.id).map((m) => [m.role, modelView(m)])),
    })),
    routes: rts,
    efforts,
    ...(scope ? { knowledgeProtection: protection[0]?.on ?? false } : {}),
  };
}
