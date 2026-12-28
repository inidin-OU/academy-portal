// The evaluation's view of the knowledge answer's route (ADR 0543): each model of it and what its server says.
import { aiPurposeSource, type AiChatPurpose, type AiPurpose } from "@academy/contracts";
import { chainFor, type AiScope, type ChainLink, type ScopeChains } from "../ai/connections.js";
import type { AiRouter } from "../ai/resolver.js";
import { withTenant, type Sql } from "../db/client.js";
import { debugIgnored, unreadBody } from "../logging/ignored.js";

/**
 * The route a knowledge answer takes, read the way the product reads it when a person asks (ADR 0543):
 * the task `chat.knowledge_answer` (`answerPurpose` in modules/mentor/history-access.ts), else the task
 * it defaults to (ADR 0197). Each model of it as the run records it: never its key.
 */
export const ANSWER_PURPOSE: AiChatPurpose = "chat.knowledge_answer";

/** What a model's own server says of the model; null where it says nothing. */
export interface ModelDetails {
  /** Who answered: an Ollama server, a vLLM-like `/v1/models`, or nobody. */
  reportedBy: "ollama" | "openai_models" | null;
  quantisation: string | null;
  parameterSize: string | null;
  /** The context the server runs the model with (Ollama's num_ctx, vLLM's max_model_len), in tokens. */
  contextLimit: number | null;
  /** The model's own most (Ollama's model_info), which a server may run below. */
  contextMax: number | null;
  /** Settings the server applies when a request names none, e.g. its temperature. */
  serverDefaults: Record<string, string | number>;
}

export const NO_DETAILS: ModelDetails = {
  reportedBy: null,
  quantisation: null,
  parameterSize: null,
  contextLimit: null,
  contextMax: null,
  serverDefaults: {},
};

export interface RouteLink {
  modelId: string;
  connectionId: string;
  vendor: string;
  model: string;
  /** The server's host, for an own server; vendors' APIs are named by the vendor. */
  host: string | null;
  effort: string | null;
  inputPrice: number | null;
  outputPrice: number | null;
  details: ModelDetails;
}

export interface RouteRecord {
  /** platform, or the organisation's id. */
  scope: string;
  requested: AiPurpose;
  /** The task whose models serve it: itself, or the one it defaults to. */
  serving: AiPurpose | null;
  links: RouteLink[];
  /** The organisation keeps its knowledge in the protection mode (ADR 0482): only its own route answers. */
  protection: boolean;
  /** Why no model would answer, as the product would refuse: null when one would. */
  refusal: "no_provider" | "platform_ai_off" | "knowledge_protection_provider" | null;
  /** Whether a model of the route costs money: then a run needs a confirmed cost cap. */
  paid: boolean;
  /** A paid model without its prices: its cost can't be counted, so no cap can hold it. */
  unpriced: boolean;
}

/** An own server, and the fake provider of a form run: no money goes anywhere. */
const FREE_VENDORS = new Set(["compatible", "fake"]);

/**
 * A model that costs money: one with a price, or a vendor's without one (its price unknown). An own
 * server without prices is the organisation's own machine.
 */
export const paidLink = (l: { vendor: string; inputPrice: number | null; outputPrice: number | null }) =>
  (l.inputPrice ?? 0) > 0 ||
  (l.outputPrice ?? 0) > 0 ||
  (!FREE_VENDORS.has(l.vendor) && (l.inputPrice === null || l.outputPrice === null));

const hostOf = (link: ChainLink) => {
  if (!link.endpoint) return null;
  try {
    return new URL(link.endpoint).host;
  } catch {
    return null;
  }
};

/** An own server's root: its address without a trailing /v1, where Ollama's own API is. */
export const serverRoot = (endpoint: string) => endpoint.replace(/\/+$/, "").replace(/\/v1$/, "");

const timed = (ms: number) => AbortSignal.timeout(ms);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Ollama's `parameters` text ("temperature 0.7\nnum_ctx 8192") as a record. */
export function ollamaParameters(text: unknown): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (typeof text !== "string") return out;
  for (const line of text.split("\n")) {
    const [, key, value] = /^\s*(\w+)\s+(.+?)\s*$/.exec(line) ?? [];
    if (!key || value === undefined) continue;
    const n = Number(value);
    out[key] = Number.isFinite(n) ? n : value.replace(/^"|"$/g, "");
  }
  return out;
}

async function ollamaDetails(f: typeof fetch, root: string, link: ChainLink): Promise<ModelDetails | null> {
  const res = await f(`${root}/api/show`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(link.apiKey ? { authorization: `Bearer ${link.apiKey}` } : {}) },
    body: JSON.stringify({ model: link.model }),
    signal: timed(5_000),
  }).catch(debugIgnored("eval.model-info", "a model server that doesn't answer has no details", null));
  if (!res?.ok) return null;
  const body = (await res.json().catch(unreadBody("eval.model-info", null))) as {
    details?: { quantization_level?: unknown; parameter_size?: unknown };
    model_info?: Record<string, unknown>;
    parameters?: unknown;
  } | null;
  if (!body?.details) return null;
  const params = ollamaParameters(body.parameters);
  const max = Object.entries(body.model_info ?? {}).find(([k]) => k.endsWith(".context_length"))?.[1];
  const { num_ctx, ...defaults } = params;
  return {
    reportedBy: "ollama",
    quantisation: typeof body.details.quantization_level === "string" ? body.details.quantization_level : null,
    parameterSize: typeof body.details.parameter_size === "string" ? body.details.parameter_size : null,
    contextLimit: num(num_ctx),
    contextMax: num(max),
    serverDefaults: defaults,
  };
}

async function modelsListDetails(f: typeof fetch, root: string, link: ChainLink): Promise<ModelDetails | null> {
  const res = await f(`${root}/v1/models`, {
    headers: link.apiKey ? { authorization: `Bearer ${link.apiKey}` } : {},
    signal: timed(5_000),
  }).catch(debugIgnored("eval.model-info", "a model server that doesn't answer has no details", null));
  if (!res?.ok) return null;
  const body = (await res.json().catch(unreadBody("eval.model-info", null))) as {
    data?: Record<string, unknown>[];
  } | null;
  const entry = body?.data?.find((m) => m.id === link.model);
  if (!entry) return null;
  const meta = (entry.meta ?? {}) as Record<string, unknown>;
  return {
    ...NO_DETAILS,
    reportedBy: "openai_models",
    contextLimit: num(entry.max_model_len) ?? num(meta.n_ctx),
    contextMax: num(meta.n_ctx_train),
  };
}

/**
 * What an own server says of the model it serves: Ollama answers `/api/show` (quantisation, the
 * context it runs with, its default parameters), vLLM and llama.cpp list `max_model_len` or `n_ctx`
 * in `/v1/models`. A vendor's API, or a server that says nothing, gives no details.
 */
export async function modelDetails(link: ChainLink, f: typeof fetch): Promise<ModelDetails> {
  if (link.vendor !== "compatible" || !link.endpoint) return NO_DETAILS;
  const root = serverRoot(link.endpoint);
  return (await ollamaDetails(f, root, link)) ?? (await modelsListDetails(f, root, link)) ?? NO_DETAILS;
}

/** An organisation by its id or its slug, as named for a run; null when none is. */
export async function resolveTenant(sql: Sql, idOrSlug: string): Promise<string | null> {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
  const [t] = uuid
    ? await sql<{ id: string }[]>`select id from tenants where id = ${idOrSlug}`
    : await sql<{ id: string }[]>`select id from tenants where slug = ${idOrSlug}`;
  return t?.id ?? null;
}

async function protectionOn(sql: Sql, tenantId: string): Promise<boolean> {
  const [t] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ on: boolean }[]>`select knowledge_protection = 'on' as on from tenants where id = ${tenantId}`,
  );
  return t?.on ?? false;
}

function refusalOf(
  chains: ScopeChains,
  scope: AiScope,
  links: ChainLink[],
  protection: boolean,
): RouteRecord["refusal"] {
  if (scope === null && !chains.enabled) return "platform_ai_off";
  if (protection && !chains.byPurpose[ANSWER_PURPOSE]?.length) return "knowledge_protection_provider";
  return links.length ? null : "no_provider";
}

/**
 * The route of knowledge answers for a scope (null: the platform's AI, which answers its own
 * learners), with each model's details asked of its server.
 */
export async function readRoute(
  deps: { sql: Sql; router: AiRouter; fetch: typeof fetch },
  scope: AiScope,
): Promise<{ record: RouteRecord; links: ChainLink[] }> {
  const { chains } = await deps.router.chains(scope);
  const links = chainFor(chains, ANSWER_PURPOSE);
  const protection = scope === null ? false : await protectionOn(deps.sql, scope);
  const serving = aiPurposeSource(ANSWER_PURPOSE, (p) => !!chains.byPurpose[p]?.length);
  const record: RouteRecord = {
    scope: scope ?? "platform",
    requested: ANSWER_PURPOSE,
    serving,
    links: await Promise.all(
      links.map(async (l) => ({
        modelId: l.modelId,
        connectionId: l.connectionId,
        vendor: l.vendor,
        model: l.model,
        host: hostOf(l),
        effort: l.effort,
        inputPrice: l.inputPrice,
        outputPrice: l.outputPrice,
        details: await modelDetails(l, deps.fetch),
      })),
    ),
    protection,
    refusal: refusalOf(chains, scope, links, protection),
    paid: links.some(paidLink),
    unpriced: links.some((l) => paidLink(l) && (l.inputPrice === null || l.outputPrice === null)),
  };
  return { record, links };
}
