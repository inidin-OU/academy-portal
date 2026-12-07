/** Listing the models of AI providers and own servers, per task, for the settings' model pickers. */
import type { AiVendor, ListModelsResponse, LlmVendor, ModelOption } from "@academy/contracts";
import { elevenModels } from "../ai/elevenlabs.js";
import type { Config } from "../config.js";
import { LLM_VENDOR_NAMES } from "../ai/resolver.js";
import { ProviderError, providerCall } from "./http.js";

/**
 * The models a key may use for one task, from the provider's model list, newest first: Admin →
 * Integrations → Prüfen offers them to pick from (and the platform's AI the same). Each vendor's
 * list has its own shape and mixes in models for other tasks, so it is read defensively and
 * filtered per task. An own server may have no list at all (`listed: false`): its model is typed in.
 */

const TIMEOUT_MS = 15_000;
/** Pages read at most from a paginated list. */
const PAGES = 10;

/** What to list: the language model of a vendor or an own server, or an OpenAI-compatible embeddings or speech server. */
export type ModelsTarget =
  | { task: "llm"; vendor: LlmVendor; apiKey?: string; endpoint: string | null }
  | { task: "embeddings" | "speech"; apiKey?: string; endpoint: string };

const iso = (seconds: unknown) =>
  typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString()
    : undefined;
const isoDate = (s: unknown) =>
  typeof s === "string" && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : undefined;

/** Newest first: by release date where known, else by name (higher versions first); one entry per id. */
function newestFirst(models: ModelOption[]): ModelOption[] {
  const seen = new Set<string>();
  return models
    .filter((m) => m.id && !seen.has(m.id) && (seen.add(m.id), true))
    .sort(
      (a, b) => (b.created ?? "").localeCompare(a.created ?? "") || b.id.localeCompare(a.id, "en", { numeric: true }),
    );
}

/** An OpenAI-compatible server's API base: /v1 added when it isn't given. */
const v1 = (url: string) => {
  const base = url.replace(/\/$/, "");
  return base.endsWith("/v1") ? base : `${base}/v1`;
};

interface OpenAiModel {
  id?: unknown;
  created?: unknown;
  /** Mistral */
  name?: unknown;
  capabilities?: { completion_chat?: unknown; audio_transcription?: unknown };
  deprecation?: unknown;
  archived?: unknown;
}

/** `GET /v1/models` of an OpenAI-compatible API. Null: the server has no such list (only asked of own servers). */
async function openAiList(
  provider: string,
  base: string,
  apiKey: string | undefined,
  ownServer: boolean,
): Promise<OpenAiModel[] | null> {
  try {
    const r = await providerCall<{ data?: unknown }>(
      provider,
      `${v1(base)}/models`,
      apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      { timeoutMs: TIMEOUT_MS },
    );
    return Array.isArray(r?.data)
      ? (r.data as OpenAiModel[]).filter((m) => m && typeof m.id === "string")
      : ownServer
        ? null
        : [];
  } catch (err) {
    if (ownServer && err instanceof ProviderError && [404, 405, 501].includes(err.status)) return null;
    throw err;
  }
}

const options = (list: OpenAiModel[]): ModelOption[] =>
  list.map((m) => ({ id: m.id as string, ...(iso(m.created) ? { created: iso(m.created) } : {}) }));

/** OpenAI's chat models: its list also holds embeddings, audio, images, moderation, completion-only and Responses-only models. */
const OPENAI_CHAT = /^(gpt-|chatgpt-|o\d)/;
const OPENAI_NOT_CHAT =
  /embedding|whisper|transcribe|tts|audio|realtime|gpt-live|image|dall-e|moderation|search|babbage|davinci|instruct|codex|deep-research|computer-use|-pro\b/;
/** Ids on an own server that obviously aren't chat models. */
const NOT_CHAT = /embed|whisper|transcribe|tts|rerank/i;

async function anthropicModels(config: Config, apiKey: string): Promise<ModelOption[]> {
  const out: ModelOption[] = [];
  let after: string | undefined;
  for (let page = 0; page < PAGES; page++) {
    const r = await providerCall<{
      data?: { id?: unknown; display_name?: unknown; created_at?: unknown }[];
      has_more?: unknown;
      last_id?: unknown;
    }>(
      LLM_VENDOR_NAMES.anthropic,
      `${config.modelLists.anthropicUrl}/v1/models?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ""}`,
      { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      { timeoutMs: TIMEOUT_MS },
    );
    // Every model in Anthropic's list is a chat model.
    for (const m of Array.isArray(r?.data) ? r.data : []) {
      if (typeof m?.id !== "string") continue;
      out.push({
        id: m.id,
        ...(typeof m.display_name === "string" ? { label: m.display_name } : {}),
        ...(isoDate(m.created_at) ? { created: isoDate(m.created_at) } : {}),
      });
    }
    if (r?.has_more !== true || typeof r.last_id !== "string") break;
    after = r.last_id;
  }
  return out;
}

/** Gemini names models "models/gemini-2.5-pro" and gives no dates: sorted by version, stable before previews. */
async function geminiModels(config: Config, apiKey: string): Promise<ModelOption[]> {
  const out: ModelOption[] = [];
  let token: string | undefined;
  for (let page = 0; page < PAGES; page++) {
    let r: {
      models?: { name?: unknown; displayName?: unknown; supportedGenerationMethods?: unknown }[];
      nextPageToken?: unknown;
    };
    try {
      r = await providerCall(
        LLM_VENDOR_NAMES.gemini,
        `${config.modelLists.geminiUrl}/v1beta/models?pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`,
        { "x-goog-api-key": apiKey },
        { timeoutMs: TIMEOUT_MS },
      );
    } catch (err) {
      // Gemini answers a wrong key with 400 "API key not valid".
      if (
        err instanceof ProviderError &&
        err.status === 400 &&
        (err.code === "API_KEY_INVALID" || /api[ _]?key/i.test(err.message))
      )
        throw new ProviderError(err.provider, 401, err.message);
      throw err;
    }
    for (const m of Array.isArray(r?.models) ? r.models : []) {
      if (
        typeof m?.name !== "string" ||
        !Array.isArray(m.supportedGenerationMethods) ||
        !m.supportedGenerationMethods.includes("generateContent")
      )
        continue;
      const id = m.name.replace(/^models\//, "");
      if (/embedding|aqa|imagen|veo|-tts|image-generation|native-audio/.test(id)) continue;
      out.push({ id, ...(typeof m.displayName === "string" ? { label: m.displayName } : {}) });
    }
    if (typeof r?.nextPageToken !== "string" || !r.nextPageToken) break;
    token = r.nextPageToken;
  }
  const version = (id: string) => Number(/^gemini-(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0);
  const preview = (id: string) => (/preview|exp|latest|-\d{3}$/.test(id) ? 1 : 0);
  return out.sort(
    (a, b) =>
      version(b.id) - version(a.id) ||
      preview(a.id) - preview(b.id) ||
      b.id.localeCompare(a.id, "en", { numeric: true }),
  );
}

/** Which known API an embeddings or speech server is (filtered to its models for the task), else an own server (all its models). */
const knownApi = (task: "embeddings" | "speech", endpoint: string): "openai" | "mistral" | null => {
  const host = new URL(endpoint).host;
  return host === "api.openai.com" ? "openai" : host === "api.mistral.ai" && task === "embeddings" ? "mistral" : null;
};

/** Azure AI Speech has services, not models: one name each (ADR 0202). */
const AZURE_SERVICES: Partial<Record<string, string>> = {
  transcription: "speech-to-text",
  speech: "neural-tts",
  pronunciation: "pronunciation-assessment",
};

/**
 * A provider's models for speech recognition or speech output (ADR 0114). OpenAI's for speech
 * recognition are only Whisper: its newer *-transcribe models give no segment timestamps, which
 * captions and transcripts need. Mistral's are its Voxtral transcribe and TTS models (not the
 * realtime ones, which stream). An own server lists all its models.
 */
export async function listAudioModels(
  config: Config,
  target: {
    kind: "transcription" | "speech" | "pronunciation" | "voice";
    vendor: AiVendor;
    apiKey?: string;
    endpoint: string | null;
  },
): Promise<ListModelsResponse> {
  const { kind, vendor } = target;
  if (vendor === "azure") return { models: AZURE_SERVICES[kind] ? [{ id: AZURE_SERVICES[kind]! }] : [], listed: true };
  if (vendor === "elevenlabs") {
    if (kind !== "transcription" && kind !== "speech") return { models: [], listed: true };
    return {
      models: await elevenModels({ endpoint: target.endpoint, apiKey: target.apiKey ?? null }, kind),
      listed: true,
    };
  }
  if (vendor === "anthropic" || vendor === "gemini" || kind === "pronunciation") return { models: [], listed: true };
  if (kind === "voice") {
    // Speech-to-speech: OpenAI's realtime and live models (gpt-realtime…, gpt-live…), not their transcription ones (gpt-live-transcribe).
    if (vendor !== "openai") return { models: [], listed: true };
    const list =
      (await openAiList(
        LLM_VENDOR_NAMES.openai,
        target.endpoint ?? config.modelLists.openaiUrl,
        target.apiKey,
        false,
      )) ?? [];
    return {
      models: newestFirst(
        options(
          list.filter(
            (m) => /^gpt-(realtime|live)/.test(m.id as string) && !/transcribe|whisper|tts/.test(m.id as string),
          ),
        ),
      ),
      listed: true,
    };
  }
  if (vendor === "compatible") {
    const list = await openAiList(new URL(target.endpoint!).host, target.endpoint!, target.apiKey, true);
    return list ? { models: newestFirst(options(list)), listed: true } : { models: [], listed: false };
  }
  const base = target.endpoint ?? (vendor === "openai" ? config.modelLists.openaiUrl : config.modelLists.mistralUrl);
  const list = (await openAiList(LLM_VENDOR_NAMES[vendor], base, target.apiKey, false)) ?? [];
  const fits = audioModelFits(vendor, kind);
  return { models: newestFirst(options(list.filter(fits))), listed: true };
}

/** Which of OpenAI's or Mistral's listed models serve speech recognition or speech output. */
function audioModelFits(vendor: AiVendor, kind: "transcription" | "speech" | "voice"): (m: OpenAiModel) => boolean {
  return vendor === "openai"
    ? kind === "transcription"
      ? (m: OpenAiModel) => (m.id as string).startsWith("whisper")
      : (m: OpenAiModel) => /tts/.test(m.id as string)
    : (m: OpenAiModel) => {
        const id = m.id as string;
        if (m.deprecation || m.archived === true || /realtime/.test(id)) return false;
        // Mistral flags audio transcription in a model's capabilities; its TTS models are named so.
        return kind === "transcription"
          ? m.capabilities?.audio_transcription === true || (id.startsWith("voxtral") && !/tts/.test(id))
          : /tts/.test(id);
      };
}

/** A provider's chat models, or an embeddings or speech server's models; `listed` false when it has no list. */
export async function listModels(config: Config, target: ModelsTarget): Promise<ListModelsResponse> {
  if (target.task === "llm") {
    const { vendor, apiKey } = target;
    switch (vendor) {
      case "anthropic":
        return { models: newestFirst(await anthropicModels(config, apiKey ?? "")), listed: true };
      case "gemini":
        return { models: await geminiModels(config, apiKey ?? ""), listed: true };
      case "openai": {
        const list = (await openAiList(LLM_VENDOR_NAMES.openai, config.modelLists.openaiUrl, apiKey, false)) ?? [];
        return {
          models: newestFirst(
            options(list.filter((m) => OPENAI_CHAT.test(m.id as string) && !OPENAI_NOT_CHAT.test(m.id as string))),
          ),
          listed: true,
        };
      }
      case "mistral": {
        const list = (await openAiList(LLM_VENDOR_NAMES.mistral, config.modelLists.mistralUrl, apiKey, false)) ?? [];
        // Mistral flags what each model does, and models due to be retired.
        const chat = list.filter(
          (m) => m.capabilities?.completion_chat === true && !m.deprecation && m.archived !== true,
        );
        return { models: newestFirst(options(chat)), listed: true };
      }
      case "compatible": {
        const list = await openAiList(new URL(target.endpoint!).host, target.endpoint!, apiKey, true);
        return list
          ? { models: newestFirst(options(list.filter((m) => !NOT_CHAT.test(m.id as string)))), listed: true }
          : { models: [], listed: false };
      }
    }
  }
  const api = knownApi(target.task, target.endpoint);
  const name = target.task === "speech" ? "Speech recognition" : "Embeddings";
  const base =
    api === "openai" ? config.modelLists.openaiUrl : api === "mistral" ? config.modelLists.mistralUrl : target.endpoint;
  const list = await openAiList(name, base, target.apiKey, api === null);
  if (!list) return { models: [], listed: false };
  const fits =
    target.task === "embeddings"
      ? api === "openai"
        ? (id: string) => id.includes("embedding")
        : api === "mistral"
          ? (id: string) => id.includes("embed")
          : () => true
      : // OpenAI's newer *-transcribe models don't give the segment timestamps captions and transcripts need: only Whisper.
        api === "openai"
        ? (id: string) => id.startsWith("whisper")
        : () => true;
  return { models: newestFirst(options(list.filter((m) => fits(m.id as string)))), listed: true };
}
