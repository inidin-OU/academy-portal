import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import type { RunInfo } from "./run-info.js";
import type { RequestImage } from "./text-citations.js";
import type { RawChatRequest, RawChatResult } from "./raw-chat.js";

export type MessageParam = Anthropic.Beta.BetaMessageParam;
export type ContentBlockParam = Anthropic.Beta.BetaContentBlockParam;

/** A passage of course material handed to the model as a citable search result. */
export interface Source {
  title: string;
  /** Stable identifier, e.g. `academy:lo:{id}@{ms}`; echoed back in citations. */
  uri: string;
  text: string;
}

/** A citation as reported by the model, pointing into the request's search results. */
export interface RawCitation {
  /** 0-based index among all search_result blocks in the request, across every message. */
  searchResultIndex: number;
  citedText: string;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** What a cached input token costs of the input price, where the provider charges other than a tenth. */
  cacheReadShare?: number;
}

export interface TutorRequest {
  system: string;
  /** Earlier turns, exactly as previously sent and received. */
  history: MessageParam[];
  /** The new user turn's content (search results + question). */
  turn: ContentBlockParam[];
  signal?: AbortSignal;
  /**
   * Called on every event the model's stream brings, also ones that show nothing (thinking, an
   * empty chunk): the router's watch counts them as signs of life (ADR 0544).
   */
  onProgress?: () => void;
}

/**
 * A model of the task that was given up before the answering one (ADR 0155, 0546). `code` is a fixed
 * code for the reason (`fallbackCode`), the only reason the usage record keeps; `error` is the
 * reason in words for messages and logs, never stored, since a provider's message may quote input.
 */
export interface FellBack {
  modelId: string;
  connectionId: string;
  vendor: string;
  model: string;
  code: string;
  error: string;
}

/** Which of a purpose's models answered (ADR 0109), for the cost record; absent outside the router. */
export interface ServedBy {
  modelId: string;
  connectionId: string;
  /** Euros per million tokens; null when unknown. */
  inputPrice: number | null;
  outputPrice: number | null;
  /** Cached input, read and written (ADR 0418); null or left out: the provider's usual share of the input price. */
  cacheReadPrice?: number | null;
  cacheWritePrice?: number | null;
  /** Earlier models of the task that failed first, and why (ADR 0155); kept with the usage record as codes (ADR 0546). */
  fellBack?: FellBack[];
  /** How the answering model was asked: prompt and schema version, parameters sent (ADR 0510). */
  run?: RunInfo;
}

export interface TutorResult {
  /** Assistant content to store verbatim and replay on the next turn. */
  content: unknown[];
  text: string;
  citations: RawCitation[];
  stopReason: string | null;
  model: string;
  usage: Usage;
  servedBy?: ServedBy;
  /** How the model was asked (ADR 0510). */
  run?: RunInfo;
}

export interface JsonRequest<T> {
  /** Which product feature asks; selects the fake provider's deterministic output. */
  feature:
    | "practice"
    | "qa_draft"
    | "video_script"
    | "knowledge_analysis"
    | "knowledge_picture"
    | "knowledge_taxonomy"
    | "knowledge_classify"
    | "knowledge_conflict"
    | "knowledge_people"
    | "knowledge_structure"
    | "knowledge_review_skeleton"
    | "knowledge_review_layout"
    | "knowledge_review_check"
    | "course_lesson"
    | "flashcards"
    | "slide_assistant"
    | "canvas_plan"
    | "companion_memory"
    | "companion_summary"
    | "companion_plan"
    | "companion_match"
    | "companion_placement"
    | "kit_checklist"
    | "kit_write"
    | "kit_repair"
    | "kit_review"
    | "kit_claims"
    | "kit_security"
    | "kit_plan"
    | "kit_critique"
    | "kit_research"
    | "kit_consensus"
    | "kit_search_check"
    | "kit_tests"
    | "kit_translate"
    | "kit_adapt"
    | "lab_playthrough"
    | "speaking_feedback"
    | "partner_feedback"
    | "speech_translation"
    | "content_check"
    | "media_check"
    | "audio_script"
    | "audio_check"
    | "language_placement"
    | "language_learned";
  system: string;
  prompt: string;
  sources: Source[];
  schema: z.ZodType<T>;
  /** Another model than the organisation's, e.g. a cheaper one for bulk work. */
  model?: string;
  /**
   * Gives up on the whole call after this long (ADR 0545), the provider's own retries and repair
   * turns included; a routed chain then tries its next provider. Left out: ten minutes in a chain.
   */
  timeoutMs?: number;
  /** Ends the call: the router's watch (ADR 0545) or the caller giving up. */
  signal?: AbortSignal;
  /** Called on every event of a streamed JSON answer, also ones that show nothing (thinking): signs of life for the watch. */
  onProgress?: () => void;
  /** Pictures sent with the prompt, for a model that reads them (ADR 0398). One without vision refuses the call. */
  images?: readonly RequestImage[];
  /**
   * How hard the model thinks for this call (ADR 0414), instead of the provider's setting: Anthropic
   * as its effort, OpenAI as its reasoning effort; the other providers ignore it.
   */
  effort?: RequestEffort;
  /**
   * The part of the prompt that stays the same over a job's calls, such as the pages it read
   * (ADR 0414). It goes before the prompt, where a provider can cache it: Anthropic marks it for its
   * cache, OpenAI caches a same beginning by itself; the others just read it first.
   */
  stable?: string;
}

/** A JSON call's signal for fetch: the caller's (the router's watch) and its own time limit, whichever ends first. */
export const jsonSignal = (req: Pick<JsonRequest<unknown>, "signal" | "timeoutMs">): AbortSignal | undefined => {
  const timeout = req.timeoutMs ? AbortSignal.timeout(req.timeoutMs) : undefined;
  return req.signal && timeout ? AbortSignal.any([req.signal, timeout]) : (req.signal ?? timeout);
};

export type RequestEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** The text for a provider that has no cache marks: the stable part first, then the prompt. */
export const withStable = (req: Pick<JsonRequest<unknown>, "stable" | "prompt">): string =>
  req.stable ? `${req.stable}\n\n${req.prompt}` : req.prompt;

export interface JsonResult<T> {
  value: T;
  model: string;
  usage: Usage;
  stopReason: string | null;
  servedBy?: ServedBy;
  /** The effort the call thought with, where the provider took one (ADR 0418: the estimate learns from it). */
  effort?: RequestEffort | null;
  /** How the model was asked (ADR 0510). */
  run?: RunInfo;
}

export const llmProviders = ["anthropic", "openai", "gemini", "mistral", "compatible", "fake"] as const;
export type LlmProviderName = (typeof llmProviders)[number];

/**
 * Model access behind one interface (HLD §10.3, LLM gateway). `anthropic`
 * calls Claude with native search-result citations; `openai`, `gemini`,
 * `mistral` and `compatible` (an organisation's own OpenAI-compatible server)
 * cite through numbered passages (text-citations.ts); `fake` produces
 * deterministic, citation-bearing output for tests and for running the
 * platform locally without an API key.
 */
export interface LlmProvider {
  readonly name: LlmProviderName;
  /** Whether its JSON answers come as a stream (Anthropic): then the router also watches them for silence (ADR 0545). */
  readonly jsonStreams?: boolean;
  streamTutor(
    req: TutorRequest,
    onText: (delta: string) => void,
    onCitation: (c: RawCitation) => void,
  ): Promise<TutorResult>;
  generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>>;
  /**
   * The workplace lab's agent (ADR 0550): an OpenAI chat-completions request with tools, answered in the
   * same dialect. OpenAI, Mistral and own servers pass it on, Anthropic translates; Gemini has none yet.
   */
  chatRaw?(req: RawChatRequest): Promise<RawChatResult>;
  /** One tiny request: the key and the model work (before an organisation's settings are stored). */
  check(): Promise<void>;
}

/** The model's output did not match the requested schema. */
export class InvalidOutputError extends Error {}

export class RefusalError extends Error {
  constructor(readonly category: string | null) {
    super("the model declined this request");
  }
}

/** One model's failed try in a routed call: which model (as the vendor names it) and why. */
export interface ModelAttempt {
  model: string;
  error: string;
}

/**
 * No model of the task has money left: each one's provider account is out of credit (or the model
 * was paused for that). Waiting helps once someone tops the account up; nothing else does.
 */
export class ResourcesExhaustedError extends Error {
  constructor(readonly attempts: ModelAttempt[]) {
    super(`ai_resources: no model has credit left (${attempts.map((a) => `${a.model}: ${a.error}`).join("; ")})`);
  }
}

/** The models a routed call tried before it gave up (RoutedProvider puts them on the error). */
export const attemptsOf = (err: unknown): ModelAttempt[] => {
  const a = (err as { attempts?: unknown } | null)?.attempts;
  return Array.isArray(a) ? (a as ModelAttempt[]) : [];
};

/**
 * A failed call in words for a job's record: each model's reason when more than one was tried,
 * so the page can say which model failed at what, not only the last one's error.
 */
export function failureText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const attempts = attemptsOf(err);
  if (err instanceof ResourcesExhaustedError || attempts.length < 2)
    return attempts.length === 1 && !(err instanceof ResourcesExhaustedError)
      ? `${attempts[0]!.model}: ${message}`
      : message;
  return `every model of the task failed: ${attempts.map((a) => `${a.model}: ${a.error}`).join(" · ")}`;
}

/** Number of search_result blocks in a list of messages, in request order. */
export function countSearchResults(messages: MessageParam[]): number {
  let n = 0;
  for (const m of messages) {
    if (typeof m.content === "string") continue;
    for (const block of m.content) if (block.type === "search_result") n++;
  }
  return n;
}

export const searchResultBlocks = (sources: Source[]): ContentBlockParam[] =>
  sources.map((s) => ({
    type: "search_result" as const,
    source: s.uri,
    title: s.title,
    content: [{ type: "text" as const, text: s.text }],
    citations: { enabled: true },
  }));
