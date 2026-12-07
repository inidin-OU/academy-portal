/**
 * The AI settings: the development fallback model, its start check, cost estimates and the defaults of the
 * organisations' limits. One part of `Config`.
 */
import { z } from "zod";
import { llmDefaultModels } from "@academy/contracts";

type Vendor = "anthropic" | "openai" | "gemini" | "mistral";

/** The AI settings, as config.ts has parsed them. */
interface AiEnv {
  NODE_ENV: "development" | "test" | "production";
  AI_PROVIDER?: Vendor | "fake";
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENAI_BASE_URL?: string;
  GEMINI_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  AI_MODEL?: string;
  AI_PRICES: string;
  AI_EFFORT: "low" | "medium" | "high" | "xhigh" | "max";
  AGE_POLICY: "on" | "off";
}

/** Default model per provider of the development fallback; set AI_MODEL to use another. */
const FALLBACK_MODELS = { ...llmDefaultModels, fake: "fake-mentor" } as const;

function aiKey(
  env: { ANTHROPIC_API_KEY?: string; OPENAI_API_KEY?: string; GEMINI_API_KEY?: string; MISTRAL_API_KEY?: string },
  provider: Vendor,
) {
  return {
    anthropic: env.ANTHROPIC_API_KEY,
    openai: env.OPENAI_API_KEY,
    gemini: env.GEMINI_API_KEY,
    mistral: env.MISTRAL_API_KEY,
  }[provider];
}

/** The fallback's provider: AI_PROVIDER, else the first provider with an API key, else fake. */
function aiProviderOf(parsed: AiEnv) {
  return (
    parsed.AI_PROVIDER ??
    (["anthropic", "openai", "gemini", "mistral"] as const).find((p) => aiKey(parsed, p)) ??
    "fake"
  );
}

/** Outside production, a provider named in AI_PROVIDER (but Anthropic) comes with its key. */
export function checkAi(parsed: AiEnv) {
  const production = parsed.NODE_ENV === "production";
  const aiProvider = aiProviderOf(parsed);
  if (!production && aiProvider !== "fake" && aiProvider !== "anthropic" && !aiKey(parsed, aiProvider)) {
    throw new Error(`AI_PROVIDER=${aiProvider} needs ${aiProvider.toUpperCase()}_API_KEY`);
  }
}

const Price = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number().optional(),
  cacheWrite: z.number().optional(),
});
/** What a model costs per million tokens: input, output, cache reads and cache writes. */
export type ModelPrice = { input: number; output: number; cacheRead: number; cacheWrite: number };

function parsePrices(raw: string): Record<string, ModelPrice> {
  try {
    const parsed = z.record(z.string(), Price).parse(JSON.parse(raw));
    return Object.fromEntries(
      Object.entries(parsed).map(([k, p]) => [
        k,
        { input: p.input, output: p.output, cacheRead: p.cacheRead ?? p.input, cacheWrite: p.cacheWrite ?? p.input },
      ]),
    );
  } catch {
    throw new Error('AI_PRICES must be JSON like {"gpt-5":{"input":1.25,"output":10}} (EUR per million tokens)');
  }
}

/** `config.ai`: the development fallback, the prices and effort, and the organisations' default limits. */
export function aiSettings(parsed: AiEnv) {
  // No language model from the configuration in production: organisations connect their own, the companion's is in the database (ADR 0018).
  const production = parsed.NODE_ENV === "production";
  const aiProvider = aiProviderOf(parsed);
  const platformAi = Boolean(
    parsed.AI_PROVIDER ||
    parsed.AI_MODEL ||
    (["anthropic", "openai", "gemini", "mistral"] as const).some((p) => aiKey(parsed, p)),
  );
  return {
    /** Development and tests only: the language model of organisations that connected none. Never in production. */
    fallback: production
      ? null
      : {
          vendor: aiProvider,
          apiKey: aiProvider === "fake" ? undefined : aiKey(parsed, aiProvider),
          baseUrl: aiProvider === "openai" ? parsed.OPENAI_BASE_URL : undefined,
          model: parsed.AI_MODEL ?? FALLBACK_MODELS[aiProvider],
        },
    /** AI_PROVIDER, AI_MODEL or a provider key set in production, where they are ignored (warned about at start). */
    ignoredPlatformSettings: production && platformAi,
    prices: parsePrices(parsed.AI_PRICES),
    effort: parsed.AI_EFFORT,
    // The organisations' defaults: the console's (operator/settings.ts), these its defaults.
    dailyTokenBudget: 2_000_000,
    userRequestsPerMinute: 20,
    agePolicy: parsed.AGE_POLICY === "on",
  };
}
