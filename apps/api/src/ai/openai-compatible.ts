import {
  RefusalError,
  jsonSignal,
  type JsonRequest,
  type JsonResult,
  type LlmProvider,
  type RawCitation,
  type RequestEffort,
  type TutorRequest,
  type TutorResult,
  type Usage,
} from "./provider.js";
import {
  CITATION_RULES,
  CitationStream,
  flattenConversation,
  generateValidatedJson,
  jsonRules,
  requestBlocks,
  turnParts,
  type ChatTurn,
} from "./text-citations.js";
import { citationVersion, promptVersion, schemaVersion, type RunInfo } from "./run-info.js";
import { providerError, sseData } from "./sse.js";
import {
  CompletionBuilder,
  openAiBody,
  usageOf,
  type ChatChunk as RawChunk,
  type ChatCompletion,
  type RawChatRequest,
  type RawChatResult,
} from "./raw-chat.js";
import { outboundFetch } from "../integrations/http.js";

interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

/**
 * A message's content: text, or (Mistral's reasoning models, some gateways) a list of parts such as
 * {type: "thinking", …} and {type: "text", text}. Only the text parts are the answer; a thinking part
 * never is.
 */
type Content = string | { type?: string; text?: unknown }[] | null | undefined;
export function contentText(content: Content): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (part && part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join("");
}

interface ChatChunk {
  model?: string;
  choices?: {
    delta?: { content?: Content; refusal?: string | null };
    message?: { content?: Content; refusal?: string | null };
    finish_reason?: string | null;
  }[];
  usage?: ChatUsage | null;
}

const toUsage = (u?: ChatUsage | null): Usage => {
  const cached = u?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    inputTokens: (u?.prompt_tokens ?? 0) - cached,
    outputTokens: u?.completion_tokens ?? 0,
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
  };
};

/** Room for an answer: not every model of these vendors takes more, so a longer one goes to a model that does (the router falls back). */
const OUTPUT_LIMIT = 16_000;
/** A call's effort as OpenAI's reasoning effort (ADR 0414); it knows no level above high. */
const REASONING_EFFORT: Record<NonNullable<JsonRequest<unknown>["effort"]>, "low" | "medium" | "high"> = {
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "high",
  max: "high",
};
/** Models that refused a reasoning effort: asked without it from then on. */
const NO_REASONING_EFFORT = new Set<string>();
const DEFAULT_BASE: Record<"openai" | "mistral", string> = {
  openai: "https://api.openai.com/v1",
  mistral: "https://api.mistral.ai/v1",
};

/** An own server's address, with the API's /v1 added when it isn't given (as for embeddings). */
const compatibleBase = (url: string) => {
  const base = url.replace(/\/$/, "");
  return base.endsWith("/v1") ? base : `${base}/v1`;
};

/**
 * OpenAI and Mistral through their Chat Completions APIs (same wire format), and an
 * organisation's own OpenAI-compatible server (`compatible`: Azure OpenAI, vLLM, Ollama, a
 * gateway), which may need no key. Citations come from [n] markers (see text-citations.ts);
 * JSON from JSON mode plus schema validation with one retry.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: "openai" | "mistral" | "compatible";
  private readonly baseUrl: string;

  constructor(
    private readonly opts: {
      provider: "openai" | "mistral" | "compatible";
      apiKey?: string;
      model: string;
      baseUrl?: string;
      /** The effort set for this model or task (ADR 0416); without it OpenAI keeps its own default. A call's own goes above it. */
      effort?: RequestEffort;
      fetch?: typeof fetch;
    },
  ) {
    this.name = opts.provider;
    if (opts.provider === "compatible" && !opts.baseUrl)
      throw new Error("an own OpenAI-compatible server needs its address");
    this.baseUrl =
      opts.provider === "compatible"
        ? compatibleBase(opts.baseUrl!)
        : (opts.baseUrl ?? DEFAULT_BASE[opts.provider]).replace(/\/$/, "");
  }

  /** OpenAI's current models take max_completion_tokens; Mistral and most other servers keep max_tokens. */
  private maxTokens(n: number) {
    return this.name === "openai" ? { max_completion_tokens: n } : { max_tokens: n };
  }

  private async post(body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
    const res = await (this.opts.fetch ?? outboundFetch)(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {}),
      },
      // OpenAI keeps no copy of the request for its dashboards (ADR 0146): what people write with the
      // companion isn't readable in the organisation's own OpenAI account.
      body: JSON.stringify({
        model: this.opts.model,
        ...this.maxTokens(OUTPUT_LIMIT),
        ...(this.name === "openai" ? { store: false } : {}),
        ...body,
      }),
      signal,
    });
    if (!res.ok) throw await providerError(this.name, res);
    return res;
  }

  /**
   * Posts with OpenAI's reasoning effort for the call's effort or the provider's (ADR 0414, 0416).
   * A model that takes none says so once; it is asked again without, and not again. The other
   * vendors are never sent one. Returns the response and the effort it was sent with (null: none).
   */
  private async postWithEffort(
    body: Record<string, unknown>,
    wanted: RequestEffort | undefined,
    model: string,
    signal: () => AbortSignal | undefined,
  ): Promise<{ res: Response; sent: RequestEffort | null }> {
    const effort =
      this.name === "openai" && wanted && !NO_REASONING_EFFORT.has(model) ? REASONING_EFFORT[wanted] : null;
    if (!effort) return { res: await this.post(body, signal()), sent: null };
    try {
      return { res: await this.post({ ...body, reasoning_effort: effort }, signal()), sent: effort };
    } catch (err) {
      if (!/reasoning_effort/i.test(err instanceof Error ? err.message : "")) throw err;
      NO_REASONING_EFFORT.add(model);
      return { res: await this.post(body, signal()), sent: null };
    }
  }

  async check(): Promise<void> {
    const res = await this.post(
      { messages: [{ role: "user", content: "ping" }], ...this.maxTokens(16) },
      AbortSignal.timeout(30_000),
    );
    await res.text();
  }

  private messages(system: string, turns: ChatTurn[]) {
    return [
      { role: "system", content: system },
      ...turns.map((t) => {
        const parts = turnParts(t);
        if (!t.images?.length && parts.length <= 1) return { role: t.role, content: parts[0] ?? "" };
        return {
          role: t.role,
          // The sources and the request as parts of their own (ADR 0510); pictures as data URLs after
          // them (ADR 0398), the way OpenAI, Mistral and compatible servers take them.
          content: [
            ...parts.map((text) => ({ type: "text", text })),
            ...(t.images ?? []).map((i) => ({
              type: "image_url",
              image_url: { url: `data:${i.mediaType};base64,${i.data.toString("base64")}` },
            })),
          ],
        };
      }),
    ];
  }

  /** How a call was asked, for the usage record (ADR 0510): the body's parameters next to the versions. */
  private run(system: string, schema: string, sent: RequestEffort | null, extra: Record<string, unknown>): RunInfo {
    return {
      prompt: promptVersion(system),
      schema,
      params: { ...this.maxTokens(OUTPUT_LIMIT), ...extra, ...(sent ? { reasoning_effort: sent } : {}) },
    };
  }

  async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    onCitation: (c: RawCitation) => void,
  ): Promise<TutorResult> {
    const { turns, passages } = flattenConversation(req.history, req.turn);
    const { res, sent } = await this.postWithEffort(
      {
        messages: this.messages(req.system + CITATION_RULES, turns),
        stream: true,
        // Usage at the end of the stream (budgets); Mistral sends it without being asked.
        ...(this.name !== "mistral" ? { stream_options: { include_usage: true } } : {}),
      },
      this.opts.effort,
      this.opts.model,
      () => req.signal,
    );
    const cites = new CitationStream(passages, onText, onCitation);
    let model = this.opts.model;
    let finish: string | null = null;
    let usage: ChatUsage | null | undefined;
    let refusal = "";
    for await (const data of sseData(res.body!)) {
      req.onProgress?.();
      if (data === "[DONE]") break;
      const chunk = JSON.parse(data) as ChatChunk;
      if (chunk.model) model = chunk.model;
      if (chunk.usage) usage = chunk.usage;
      for (const choice of chunk.choices ?? []) {
        const piece = contentText(choice.delta?.content);
        if (piece) cites.push(piece);
        if (choice.delta?.refusal) refusal += choice.delta.refusal;
        if (choice.finish_reason) finish = choice.finish_reason;
      }
    }
    const text = cites.end();
    if (refusal || finish === "content_filter") throw new RefusalError(refusal ? "refusal" : "content_filter");
    return {
      content: cites.blocks,
      text,
      citations: cites.citations,
      stopReason: finish,
      model,
      usage: toUsage(usage),
      run: this.run(req.system, citationVersion(CITATION_RULES), sent, { stream: true }),
    };
  }

  /**
   * The workplace lab's agent (ADR 0550): its OpenAI request, checked (raw-chat.ts), goes on as it is,
   * with this provider's model and the output limit; the answer, streamed or whole, comes back the same way.
   */
  async chatRaw(req: RawChatRequest): Promise<RawChatResult> {
    const stream = req.body.stream === true;
    const res = await this.post(
      {
        ...openAiBody(req.body),
        ...this.maxTokens(req.maxTokens),
        ...(stream && this.name !== "mistral" ? { stream_options: { include_usage: true } } : {}),
      },
      req.signal,
    );
    const run: RunInfo = {
      prompt: "lab-agent",
      schema: "openai-chat",
      params: { ...this.maxTokens(req.maxTokens), stream },
    };
    if (!stream) {
      const completion = (await res.json()) as ChatCompletion;
      const usage = usageOf(completion.usage);
      const model = completion.model ?? this.opts.model;
      return { completion, model, usage, stopReason: completion.choices?.[0]?.finish_reason ?? null, run };
    }
    const built = new CompletionBuilder();
    const wantsUsage = req.body.stream_options?.include_usage === true;
    for await (const data of sseData(res.body!)) {
      if (data === "[DONE]") break;
      const chunk = JSON.parse(data) as RawChunk;
      built.add(chunk);
      // A part with usage alone only to an agent that asked for it.
      if (chunk.choices?.length || wantsUsage) req.onChunk?.(chunk);
    }
    const completion = built.completion(this.opts.model);
    return { completion, model: completion.model, usage: built.usage ?? usageOf(null), stopReason: built.finish, run };
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    // The stable part first (ADR 0414): OpenAI caches a same beginning of 1,024 tokens and more by itself.
    const base: ChatTurn[] = [
      {
        role: "user",
        text: req.prompt,
        blocks: requestBlocks(req),
        ...(req.images?.length ? { images: req.images } : {}),
      },
    ];
    const total: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const model = req.model ?? this.opts.model;
    let sent: RequestEffort | null = null;
    const { value, reply } = await generateValidatedJson(
      req.schema,
      async (followUp) => {
        const request = {
          ...(req.model ? { model: req.model } : {}),
          messages: this.messages(req.system + jsonRules(req.schema), [...base, ...followUp]),
          response_format: { type: "json_object" },
        };
        const { res, sent: sentNow } = await this.postWithEffort(request, req.effort ?? this.opts.effort, model, () =>
          jsonSignal(req),
        );
        sent = sentNow;
        const body = (await res.json()) as ChatChunk;
        const choice = body.choices?.[0];
        if (choice?.message?.refusal || choice?.finish_reason === "content_filter")
          throw new RefusalError(choice?.message?.refusal ? "refusal" : "content_filter");
        const u = toUsage(body.usage);
        total.inputTokens += u.inputTokens;
        total.outputTokens += u.outputTokens;
        total.cacheReadTokens += u.cacheReadTokens;
        return {
          text: contentText(choice?.message?.content),
          model: body.model ?? req.model ?? this.opts.model,
          stop: choice?.finish_reason ?? null,
        };
      },
      OUTPUT_LIMIT,
    );
    return {
      value,
      model: reply.model,
      usage: total,
      stopReason: reply.stop,
      effort: sent,
      run: this.run(req.system, schemaVersion(req.schema), sent, { response_format: "json_object" }),
    };
  }
}
