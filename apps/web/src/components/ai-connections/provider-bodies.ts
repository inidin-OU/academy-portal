/** What a provider's form sends: the model lists to load, a new provider, or only what changed on one. */
import {
  aiModelRoles,
  type AiConnectionView,
  type AiEffort,
  type AiModelRole,
  type AiRoleEfforts,
  type AiRoleModels,
  type AiRolePrices,
  type AiVendor,
} from "@academy/contracts";
import { amount, isText, thinks } from "./common";
import type { Prices } from "./model-fields";

/** The form as the bodies read it. */
export interface ProviderInput {
  vendor: AiVendor;
  key: string;
  endpoint: string;
  name: string;
  models: Partial<Record<AiModelRole, string>>;
  prices: Prices;
  efforts: Partial<Record<AiModelRole, AiEffort | "">>;
  chosen: AiModelRole[];
}

/** Whether the vendor is reached at an address of its own (an own server, Azure, ElevenLabs in the EU). */
const sendsEndpoint = (f: Pick<ProviderInput, "vendor" | "endpoint">) =>
  f.vendor === "compatible" || f.vendor === "azure" || (f.vendor === "elevenlabs" && !!f.endpoint.trim());

/** What loading the lists of models and voices asks with: the stored provider, or the vendor with its address and key. */
export const listBody = (f: ProviderInput, connection: AiConnectionView | undefined) =>
  connection
    ? { connectionId: connection.id, ...(f.key ? { apiKey: f.key } : {}) }
    : {
        vendor: f.vendor,
        ...(sendsEndpoint(f) ? { endpoint: f.endpoint.trim() } : {}),
        ...(f.key ? { apiKey: f.key } : {}),
      };

/** A role's prices as numbers; cache prices only for text models (ADR 0418). */
export const priceOf = (prices: Prices, role: AiModelRole) => {
  const p = prices[role];
  const base = { input: amount(p?.input ?? ""), output: amount(p?.output ?? "") };
  return isText(role)
    ? { ...base, cacheRead: amount(p?.cacheRead ?? ""), cacheWrite: amount(p?.cacheWrite ?? "") }
    : base;
};

/** The efforts set for the chosen text models, where the vendor takes one (ADR 0416). */
export const effortsGiven = (f: ProviderInput): AiRoleEfforts =>
  thinks(f.vendor)
    ? Object.fromEntries(
        f.chosen
          .filter(isText)
          .filter((r) => f.efforts[r])
          .map((r) => [r, f.efforts[r] as AiEffort]),
      )
    : {};

/** A new provider: everything given. */
export function addBody(f: ProviderInput, budget: number | null, voice: string) {
  const rolePrices: AiRolePrices = {};
  for (const r of f.chosen) {
    const p = priceOf(f.prices, r);
    if (Object.values(p).some((v) => v !== null)) rolePrices[r] = p;
  }
  const given = effortsGiven(f);
  return {
    vendor: f.vendor,
    ...(f.name.trim() ? { name: f.name.trim() } : {}),
    ...(f.key ? { apiKey: f.key } : {}),
    ...(sendsEndpoint(f) ? { endpoint: f.endpoint.trim() } : {}),
    monthlyBudget: budget,
    models: Object.fromEntries(f.chosen.map((r) => [r, f.models[r]!.trim()])),
    ...(Object.keys(rolePrices).length ? { prices: rolePrices } : {}),
    ...(Object.keys(given).length ? { efforts: given } : {}),
    ...(voice ? { voice } : {}),
  };
}

/** The efforts that differ from the stored ones. */
function changedEfforts(f: ProviderInput, c: AiConnectionView): AiRoleEfforts {
  const changed: AiRoleEfforts = {};
  if (thinks(f.vendor))
    for (const r of f.chosen.filter(isText))
      if ((f.efforts[r] || null) !== (c.models[r]?.effort ?? null))
        changed[r] = (f.efforts[r] || null) as AiEffort | null;
  return changed;
}

/** Whether a role's prices differ from the stored ones; cache prices count for text models (ADR 0418). */
function priceChanged(p: ReturnType<typeof priceOf>, old: AiConnectionView["models"][AiModelRole], r: AiModelRole) {
  const cacheChanged =
    isText(r) &&
    "cacheRead" in p &&
    (p.cacheRead !== (old?.cacheReadPrice ?? null) || p.cacheWrite !== (old?.cacheWritePrice ?? null));
  return p.input !== (old?.inputPrice ?? null) || p.output !== (old?.outputPrice ?? null) || cacheChanged;
}

/** The models that differ from the stored ones, and the prices of a changed model or a changed price. */
function changedModels(f: ProviderInput, c: AiConnectionView) {
  const models: AiRoleModels = {};
  const prices: AiRolePrices = {};
  for (const r of aiModelRoles) {
    const now = f.models[r]?.trim() || null;
    const before = c.models[r]?.model ?? null;
    if (now !== before) models[r] = now;
    if (!now) continue;
    const p = priceOf(f.prices, r);
    if (now !== before || priceChanged(p, c.models[r], r)) prices[r] = p;
  }
  return { models, prices };
}

/** A stored provider: only what changed. */
export function updateBody(f: ProviderInput, c: AiConnectionView, budget: number | null, voice: string) {
  const efforts = changedEfforts(f, c);
  const { models, prices } = changedModels(f, c);
  const reached = f.vendor === "compatible" || f.vendor === "azure" || f.vendor === "elevenlabs";
  return {
    ...(f.name.trim() && f.name.trim() !== c.name ? { name: f.name.trim() } : {}),
    ...(f.key ? { apiKey: f.key } : {}),
    ...(reached && f.endpoint.trim() && f.endpoint.trim() !== c.endpoint ? { endpoint: f.endpoint.trim() } : {}),
    ...(budget !== c.monthlyBudget ? { monthlyBudget: budget } : {}),
    ...(Object.keys(models).length ? { models } : {}),
    ...(Object.keys(prices).length ? { prices } : {}),
    ...(Object.keys(efforts).length ? { efforts } : {}),
    ...(voice && voice !== (c.models.speech?.voice ?? null) ? { voice } : {}),
  };
}
