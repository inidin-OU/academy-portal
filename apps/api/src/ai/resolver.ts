import {
  llmDefaultModels,
  type AiChatPurpose,
  type AiChatRole,
  type AiPurpose,
  type AiSpeechPurpose,
  type AiTranscriptionPurpose,
  type LlmVendor,
} from "@academy/contracts";
import { RoutedPronunciation, RoutedSpeech, RoutedTranscription, type AudioServed } from "./audio.js";
import type { Sql } from "../db/client.js";
import { ProviderError } from "../integrations/http.js";
import { AnthropicProvider, type Effort } from "./anthropic.js";
import { chainFor, chatVendor, type AiKeys, type AiScope, type ChainLink, type ScopeChains } from "./connections.js";
import { loadChains } from "./chains.js";
import { FakeProvider } from "./fake.js";
import { GeminiProvider } from "./gemini.js";
import { OpenAiCompatibleProvider } from "./openai-compatible.js";
import { reportOrgOutage, reportOutage, type OnOutage } from "./outages.js";
import type { LlmProvider } from "./provider.js";
import { Breaker, RoutedProvider } from "./routed.js";
import { DEFAULT_STREAMING, limitsFor, readStreaming, type StreamingSetting } from "./stream-watch.js";

/** Brand names, for messages and the settings card. */
export const LLM_VENDOR_NAMES: Record<LlmVendor, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  mistral: "Mistral AI",
  gemini: "Google Gemini",
  compatible: "OpenAI-compatible server",
};

export interface LlmSettings {
  /** `fake`: deterministic answers, for development and tests only. */
  vendor: LlmVendor | "fake";
  apiKey?: string;
  /** The vendor's default when left out; an own server always names its model. */
  model?: string;
  /** Another address for the vendor's API; required for `compatible`. */
  baseUrl?: string;
  /** How hard it thinks where nothing else is set (Anthropic). */
  effort: Effort;
  /**
   * The effort set for this model or task (ADR 0416), null or left out where the default applies.
   * OpenAI's reasoning models get only this one: without it they keep their own default.
   */
  ownEffort?: Effort | null;
}

/** A language model client from settings: a connection's model, or the development fallback. */
export function createLlmProvider(s: LlmSettings): LlmProvider {
  const model = s.model ?? (s.vendor === "compatible" || s.vendor === "fake" ? undefined : llmDefaultModels[s.vendor]);
  switch (s.vendor) {
    case "anthropic":
      return new AnthropicProvider({ apiKey: s.apiKey, model: model!, effort: s.effort });
    case "openai":
    case "mistral":
    case "compatible":
      if (!model) throw new Error("an own OpenAI-compatible server needs a model name");
      return new OpenAiCompatibleProvider({
        provider: s.vendor,
        apiKey: s.apiKey,
        model,
        baseUrl: s.baseUrl,
        effort: s.ownEffort ?? undefined,
      });
    case "gemini":
      return new GeminiProvider({ apiKey: s.apiKey ?? "", model: model! });
    case "fake":
      return new FakeProvider();
  }
}

/** The client for a task's model (ADR 0416): its effort is the task's or the model's, else the platform default. */
export const linkProvider = (link: ChainLink, defaultEffort: Effort): LlmProvider =>
  createLlmProvider({
    vendor: chatVendor(link.vendor),
    apiKey: link.apiKey ?? undefined,
    model: link.model,
    baseUrl: link.endpoint ?? undefined,
    effort: link.effort ?? defaultEffort,
    ownEffort: link.effort,
  });

/** Clients are kept per model and effort: a task with an effort of its own gets a client of its own. */
const clientKey = (link: Pick<ChainLink, "modelId" | "effort">) => `${link.modelId}:${link.effort ?? ""}`;

/**
 * Checks a language model answers with this key and model (one tiny request), before it is
 * stored. Failures become ProviderError, like the other integrations'.
 */
export async function checkLlm(s: LlmSettings & { vendor: LlmVendor }): Promise<void> {
  const name = LLM_VENDOR_NAMES[s.vendor];
  try {
    await createLlmProvider(s).check();
  } catch (err) {
    let status = typeof (err as { status?: unknown }).status === "number" ? (err as { status: number }).status : 0;
    const message = err instanceof Error ? err.message : String(err);
    // Gemini answers a wrong key with 400 "API key not valid".
    if (status === 400 && /api[ _]?key/i.test(message)) status = 401;
    throw new ProviderError(name, status, status ? message : `the server could not be reached: ${message}`);
  }
}

/** How long a scope's set-up is used before it is read again (at once on this node after a change). */
const TTL_MS = 60_000;

interface Kept {
  chains: ScopeChains;
  at: number;
  /** Clients per model, rebuilt when the set-up is read again. */
  clients: Map<string, LlmProvider>;
}

/**
 * Which models serve which purpose, per scope (ADR 0109): the platform's connections and each
 * organisation's, read once a minute. Paused and over-budget models step back (routed.ts). Only
 * development and tests have a fallback (AI_PROVIDER, `fake` by default) for a scope that
 * connected nothing.
 */
export class AiRouter {
  private readonly cache = new Map<string, Kept>();
  readonly breaker = new Breaker();
  /** The platform's limits for silent streams (ADR 0544), read again after a minute like the chains. */
  private streaming: { setting: StreamingSetting; at: number } | null = null;

  /** The limits for streamed answers, from the console's setting; its defaults while it can't be read. */
  async streamingSetting(): Promise<StreamingSetting> {
    const now = Date.now();
    if (this.streaming && now - this.streaming.at < TTL_MS) return this.streaming.setting;
    const setting = await readStreaming(this.deps.sql).catch(() => DEFAULT_STREAMING);
    this.streaming = { setting, at: now };
    return setting;
  }

  constructor(
    private readonly deps: {
      sql: Sql;
      keys: AiKeys;
      effort: Effort;
      /** Development and tests only; never set in production. Tests may swap it for a spy. */
      fallback: LlmProvider | null;
    },
  ) {}

  get fallback(): LlmProvider | null {
    return this.deps.fallback;
  }

  set fallback(provider: LlmProvider | null) {
    this.deps.fallback = provider;
  }

  get keys(): AiKeys {
    return this.deps.keys;
  }

  get effort(): Effort {
    return this.deps.effort;
  }

  private key = (scope: AiScope) => scope ?? "platform";

  async chains(scope: AiScope): Promise<Kept> {
    const now = Date.now();
    const hit = this.cache.get(this.key(scope));
    if (hit && now - hit.at < TTL_MS) return hit;
    const kept: Kept = { chains: await loadChains(this.deps.sql, this.deps.keys, scope), at: now, clients: new Map() };
    if (this.cache.size > 1000) this.cache.clear();
    this.cache.set(this.key(scope), kept);
    return kept;
  }

  /** Drops what is kept for the scope after a change on this node (other nodes notice within a minute). */
  forget(scope: AiScope): void {
    this.cache.delete(this.key(scope));
  }

  /**
   * The scope's models for a text purpose behind one provider, or null: none connected (or, for
   * the platform, its AI switched off) and no development fallback. `role` asks for another text role's
   * models than the task's own (the workplace lab's agent, ADR 0550).
   */
  async chat(scope: AiScope, purpose: AiChatPurpose = "chat.default", role?: AiChatRole): Promise<LlmProvider | null> {
    const { chains, clients } = await this.chains(scope);
    if (scope === null && !chains.enabled) return Object.keys(chains.byPurpose).length ? null : this.deps.fallback;
    const links = chainFor(chains, purpose, role);
    if (!links.length) return scope === null && Object.keys(chains.byPurpose).length ? null : this.deps.fallback;
    const streaming = await this.streamingSetting();
    return new RoutedProvider(
      links.map((link) => ({ link, provider: this.client(clients, link) })),
      this.breaker,
      undefined,
      { streamLimits: (link) => limitsFor(streaming, link.vendor), onOutage: this.outage(scope, purpose) },
    );
  }

  /**
   * Where a task's total outage is reported: the platform's chains into the console's log (ADR 0547),
   * an organisation's own chain into its own table, for its administrators only (ADR 0551).
   */
  outage(scope: AiScope, purpose: AiPurpose): OnOutage {
    return scope === null ? reportOutage(this.deps.sql, purpose) : reportOrgOutage(this.deps.sql, scope, purpose);
  }

  /**
   * A task's models only when the task has providers of its own and its first one is another than
   * `apart`'s: for a second, independent check (ADR 0125). Null otherwise, with why.
   */
  async independent(
    scope: AiScope,
    purpose: AiChatPurpose,
    apart: AiChatPurpose,
  ): Promise<{ provider: LlmProvider | null; reason: "no_provider" | "same_provider" | "platform_ai_off" | null }> {
    const { chains } = await this.chains(scope);
    if (scope === null && !chains.enabled) return { provider: null, reason: "platform_ai_off" };
    if (!chains.byPurpose[purpose]?.length) return { provider: null, reason: "no_provider" };
    const mine = chainFor(chains, purpose)[0];
    const theirs = chainFor(chains, apart)[0];
    if (!mine) return { provider: null, reason: "no_provider" };
    if (theirs && theirs.connectionId === mine.connectionId) return { provider: null, reason: "same_provider" };
    return { provider: await this.chat(scope, purpose), reason: null };
  }

  /**
   * Models of different providers for these tasks, one each, or null when two of them would be the
   * same provider (ADR 0173): a vendor once, an own server once by its address.
   */
  async distinct(
    scope: AiScope,
    purposes: AiChatPurpose[],
  ): Promise<{ provider: LlmProvider; voter: string }[] | null> {
    const { chains } = await this.chains(scope);
    if (scope === null && !chains.enabled) return null;
    const heads = purposes.map((p) => chainFor(chains, p)[0]);
    if (heads.some((h) => !h)) return null;
    const voters = heads.map((h) =>
      h!.vendor === "compatible"
        ? `compatible:${h!.endpoint ? new URL(h!.endpoint).host : h!.connectionId}`
        : h!.vendor,
    );
    if (new Set(voters).size !== voters.length) return null;
    const providers = await Promise.all(purposes.map((p) => this.chat(scope, p)));
    if (providers.some((p) => !p)) return null;
    return providers.map((provider, i) => ({ provider: provider!, voter: voters[i]! }));
  }

  /** The model that makes the scope's embeddings, or null. */
  async embeddingsLink(scope: AiScope): Promise<ChainLink | null> {
    const { chains } = await this.chains(scope);
    return chainFor(chains, "embeddings")[0] ?? null;
  }

  /** The scope's speech-model links for a speech task, or none (for the platform also while its AI is switched off). */
  async audioLinks(
    scope: AiScope,
    purpose: AiTranscriptionPurpose | AiSpeechPurpose | "pronunciation.assess" | "voice.agent",
  ): Promise<ChainLink[]> {
    return this.links(scope, purpose);
  }

  /** The scope's links for any task, without stepping in from elsewhere (to say who receives a task's data, ADR 0318). */
  async links(scope: AiScope, purpose: AiPurpose): Promise<ChainLink[]> {
    const { chains } = await this.chains(scope);
    if (scope === null && !chains.enabled) return [];
    return chainFor(chains, purpose);
  }

  /** The scope's speech recognition for a task (ADR 0114), or null when none of its providers has a model for it. */
  async transcriber(
    scope: AiScope,
    purpose: AiTranscriptionPurpose,
    onServed?: (s: AudioServed) => void | Promise<void>,
  ): Promise<RoutedTranscription | null> {
    const links = await this.audioLinks(scope, purpose);
    return links.length ? new RoutedTranscription(links, this.breaker, onServed, this.outage(scope, purpose)) : null;
  }

  /** The scope's pronunciation assessment (ADR 0202), or null. */
  async assessor(
    scope: AiScope,
    onServed?: (s: AudioServed) => void | Promise<void>,
  ): Promise<RoutedPronunciation | null> {
    const links = await this.audioLinks(scope, "pronunciation.assess");
    return links.length
      ? new RoutedPronunciation(links, this.breaker, onServed, this.outage(scope, "pronunciation.assess"))
      : null;
  }

  /** The scope's speech output for a task, or null. */
  async speaker(
    scope: AiScope,
    purpose: AiSpeechPurpose,
    onServed?: (s: AudioServed) => void | Promise<void>,
  ): Promise<RoutedSpeech | null> {
    const links = await this.audioLinks(scope, purpose);
    return links.length ? new RoutedSpeech(links, this.breaker, purpose, onServed, this.outage(scope, purpose)) : null;
  }

  private client(clients: Map<string, LlmProvider>, link: ChainLink): LlmProvider {
    const key = clientKey(link);
    let c = clients.get(key);
    if (!c) {
      c = linkProvider(link, this.deps.effort);
      clients.set(key, c);
    }
    return c;
  }
}

/**
 * An organisation's AI. Everything an organisation provides or does runs on its connections, and
 * so do the companion and the knowledge bot for its own accounts: whose account, whose AI (ADR 0109).
 */
export class LlmResolver {
  constructor(private readonly router: AiRouter) {}

  get fallback(): LlmProvider | null {
    return this.router.fallback;
  }

  set fallback(provider: LlmProvider | null) {
    this.router.fallback = provider;
  }

  /** The organisation's models for a purpose, or null when it connected none (and there is no development fallback). */
  forTenant(tenantId: string, purpose: AiChatPurpose = "chat.default", role?: AiChatRole): Promise<LlmProvider | null> {
    return this.router.chat(tenantId, purpose, role);
  }

  /** Whether the organisation connected a language model of its own. */
  async connected(tenantId: string): Promise<boolean> {
    const { chains } = await this.router.chains(tenantId);
    return (chains.byPurpose["chat.default"]?.length ?? 0) > 0;
  }

  /** Drops the kept set-up after the settings changed on this node (other nodes notice within a minute). */
  forget(tenantId: string): void {
    this.router.forget(tenantId);
  }
}

/**
 * The platform's AI: the companion of its own learners (free and Pro), Pro's functions and later
 * the course studio. Platform administrators connect it in the platform area and switch it on.
 */
export class PlatformLlm {
  constructor(private readonly router: AiRouter) {}

  /** The platform's models for a purpose, or null: switched off, nothing stored (and no development fallback). */
  get(purpose: AiChatPurpose = "chat.companion", role?: AiChatRole): Promise<LlmProvider | null> {
    return this.router.chat(null, purpose, role);
  }

  /** Drops the kept set-up after a platform administrator changed it on this node. */
  forget(): void {
    this.router.forget(null);
  }
}
