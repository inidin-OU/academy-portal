import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import {
  InvalidOutputError,
  RefusalError,
  searchResultBlocks,
  type JsonRequest,
  type JsonResult,
  type LlmProvider,
  type RawCitation,
  type TutorRequest,
  type TutorResult,
  type Usage,
} from "./provider.js";
import { cutOffError, generateValidatedJson, jsonRules } from "./text-citations.js";
import { promptVersion, schemaVersion, type RunInfo } from "./run-info.js";
import { AnthropicChunks, fromAnthropic, toAnthropic } from "./raw-anthropic.js";
import type { RawChatRequest, RawChatResult } from "./raw-chat.js";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** The API's answer to a schema it can't compile into a grammar for structured output. */
const GRAMMAR_TOO_LARGE = /grammar is too large|schema is too (large|complex)|too many strict tools/i;

/** Pictures as base64 image blocks before the text (ADR 0398). */
const imageBlocks = (req: JsonRequest<unknown>): Anthropic.Beta.BetaContentBlockParam[] =>
  (req.images ?? []).map((i) => ({
    type: "image",
    source: { type: "base64", media_type: i.mediaType, data: i.data.toString("base64") },
  }));
/**
 * The part of a prompt that stays the same over a job's calls (ADR 0414), first and marked for the
 * cache: the next call within five minutes reads it at a tenth of the price (Opus and Sonnet 5.5 at
 * a twentieth). Five minutes keeps the cost as recorded (a write at 1.25×); each read keeps it warm.
 */
const stableBlocks = (req: JsonRequest<unknown>): Anthropic.Beta.BetaContentBlockParam[] =>
  req.stable ? [{ type: "text", text: req.stable, cache_control: { type: "ephemeral" } }] : [];
/** Schemas the API refused once; they go as text right away from then on. */
const schemaTooLarge = new WeakSet<object>();
/**
 * Room for a JSON answer: the thinking counts toward it, so 16,000 cut whole course designs off.
 * The current models give 128,000; this much needs streaming (the SDK refuses it without).
 */
export const JSON_MAX_TOKENS = 64_000;

/** How a call was asked, for the usage record (ADR 0510): the same parameters as the request below. */
const runInfo = (system: string, schema: string, maxTokens: number, effort: Effort, extra = {}): RunInfo => ({
  prompt: promptVersion(system),
  schema,
  params: { max_tokens: maxTokens, thinking: "adaptive", effort, ...extra },
});

/**
 * How a JSON call is sent (ADR 0545): the SDK's `timeout` holds only until the response's headers,
 * so the whole call is ended by the signal (the router's watch); every event of the stream is a sign of life.
 */
const jsonOptions = (req: JsonRequest<unknown>) =>
  req.timeoutMs || req.signal
    ? { ...(req.timeoutMs ? { timeout: req.timeoutMs } : {}), ...(req.signal ? { signal: req.signal } : {}) }
    : undefined;

const toUsage = (u: Anthropic.Beta.BetaUsage | Anthropic.Usage): Usage => ({
  inputTokens: u.input_tokens,
  outputTokens: u.output_tokens,
  cacheReadTokens: u.cache_read_input_tokens ?? 0,
  cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
});

/**
 * Claude via the official SDK.
 * - Course material goes in as `search_result` blocks with citations enabled,
 *   so answers carry `search_result_location` citations.
 * - The system prompt is static and cached; the conversation is append-only,
 *   which keeps the prompt cache warm and replayed thinking blocks valid.
 * - No refusal fallbacks (ADR 0516): only models of the configured chain answer, so a refusal
 *   stops the call with a RefusalError instead of moving to a model nobody chose.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic" as const;
  readonly jsonStreams = true;
  private readonly client: Anthropic;

  constructor(private readonly opts: { apiKey?: string; model: string; effort: Effort; fetch?: typeof fetch }) {
    this.client = new Anthropic({
      ...(opts.apiKey ? { apiKey: opts.apiKey } : {}),
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });
  }

  async streamTutor(
    req: TutorRequest,
    onText: (d: string) => void,
    onCitation: (c: RawCitation) => void,
  ): Promise<TutorResult> {
    const stream = this.client.beta.messages.stream(
      {
        model: this.opts.model,
        max_tokens: 16000,
        thinking: { type: "adaptive" },
        output_config: { effort: this.opts.effort },
        // Caches the system prompt and, on later turns, the conversation so far.
        cache_control: { type: "ephemeral" },
        system: req.system,
        messages: [...req.history, { role: "user", content: req.turn }],
      },
      { signal: req.signal },
    );

    for await (const event of stream) {
      req.onProgress?.();
      if (event.type !== "content_block_delta") continue;
      if (event.delta.type === "text_delta") onText(event.delta.text);
      else if (event.delta.type === "citations_delta" && event.delta.citation.type === "search_result_location") {
        onCitation({
          searchResultIndex: event.delta.citation.search_result_index,
          citedText: event.delta.citation.cited_text,
        });
      }
    }
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") throw new RefusalError(message.stop_details?.category ?? null);

    const citations: RawCitation[] = [];
    let text = "";
    for (const block of message.content) {
      if (block.type !== "text") continue;
      text += block.text;
      for (const c of block.citations ?? []) {
        if (c.type === "search_result_location")
          citations.push({ searchResultIndex: c.search_result_index, citedText: c.cited_text });
      }
    }
    return {
      content: message.content as unknown[],
      text,
      citations,
      stopReason: message.stop_reason,
      model: message.model,
      usage: toUsage(message.usage),
      run: runInfo(req.system, "search_result", 16000, this.opts.effort, { stream: true }),
    };
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    if (schemaTooLarge.has(req.schema)) return this.generateJsonByText(req);
    try {
      return await this.generateStructured(req);
    } catch (err) {
      // The API compiles the schema into a grammar and refuses ones too large for that (a whole
      // course design is one). Then the same request goes as text, checked against the schema here.
      if (!(err instanceof Anthropic.BadRequestError) || !GRAMMAR_TOO_LARGE.test(err.message)) throw err;
      schemaTooLarge.add(req.schema);
      return this.generateJsonByText(req);
    }
  }

  /** JSON without schema-enforced output: the schema goes into the prompt, the reply is validated. */
  private async generateJsonByText<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const content = [
      ...stableBlocks(req),
      ...(searchResultBlocks(req.sources).map((b) => ({
        ...b,
        citations: { enabled: false },
      })) as Anthropic.Beta.BetaContentBlockParam[]),
      ...imageBlocks(req),
      { type: "text" as const, text: req.prompt + jsonRules(req.schema) },
    ];
    const { value, reply } = await generateValidatedJson(
      req.schema,
      async (followUp) => {
        const stream = this.client.beta.messages.stream(
          {
            model: req.model ?? this.opts.model,
            max_tokens: JSON_MAX_TOKENS,
            thinking: { type: "adaptive" },
            output_config: { effort: req.effort ?? this.opts.effort },
            system: req.system,
            messages: [{ role: "user", content }, ...followUp.map((t) => ({ role: t.role, content: t.text }))],
          },
          jsonOptions(req),
        );
        if (req.onProgress) stream.on("streamEvent", req.onProgress);
        const response = await stream.finalMessage();
        if (response.stop_reason === "refusal") throw new RefusalError(response.stop_details?.category ?? null);
        const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
        return { text, stop: response.stop_reason, model: response.model, usage: toUsage(response.usage) };
      },
      JSON_MAX_TOKENS,
    );
    return {
      value,
      model: reply.model,
      usage: reply.usage,
      stopReason: reply.stop,
      effort: req.effort ?? this.opts.effort,
      run: runInfo(req.system, schemaVersion(req.schema), JSON_MAX_TOKENS, req.effort ?? this.opts.effort, {
        output: "text",
      }),
    };
  }

  private async generateStructured<T>(req: JsonRequest<T>): Promise<JsonResult<T>> {
    const response = await this.parse(req, {
      model: req.model ?? this.opts.model,
      max_tokens: JSON_MAX_TOKENS,
      thinking: { type: "adaptive" },
      output_config: { effort: req.effort ?? this.opts.effort, format: betaZodOutputFormat(req.schema as z.ZodType) },
      system: req.system,
      messages: [
        {
          role: "user",
          content: [
            ...stableBlocks(req),
            // Citations are incompatible with structured output, so they are off here.
            ...(searchResultBlocks(req.sources).map((b) => ({
              ...b,
              citations: { enabled: false },
            })) as Anthropic.Beta.BetaContentBlockParam[]),
            ...imageBlocks(req),
            { type: "text", text: req.prompt },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") throw new RefusalError(response.stop_details?.category ?? null);
    const parsed = req.schema.safeParse(response.parsed_output);
    if (!parsed.success) {
      throw new InvalidOutputError(
        response.stop_reason === "max_tokens"
          ? cutOffError(JSON_MAX_TOKENS).message
          : `model output did not match the schema (stop: ${response.stop_reason})`,
      );
    }
    return {
      value: parsed.data,
      model: response.model,
      usage: toUsage(response.usage),
      stopReason: response.stop_reason,
      effort: req.effort ?? this.opts.effort,
      run: runInfo(req.system, schemaVersion(req.schema), JSON_MAX_TOKENS, req.effort ?? this.opts.effort, {
        output: "structured",
      }),
    };
  }

  /** The workplace lab's agent in OpenAI's dialect (ADR 0550), translated both ways (raw-anthropic.ts). */
  async chatRaw(req: RawChatRequest): Promise<RawChatResult> {
    const params = toAnthropic(req.body, this.opts.model, req.maxTokens);
    const run: RunInfo = { prompt: "lab-agent", schema: "openai-chat", params: { max_tokens: req.maxTokens } };
    if (req.body.stream !== true)
      return { ...fromAnthropic(await this.client.messages.create(params, { signal: req.signal })), run };
    const out = new AnthropicChunks(req, this.opts.model);
    for await (const event of this.client.messages.stream(params, { signal: req.signal })) out.event(event);
    return { ...out.end(), run };
  }

  async check(): Promise<void> {
    await this.client.messages.create(
      { model: this.opts.model, max_tokens: 1, messages: [{ role: "user", content: "ping" }] },
      { timeout: 30_000, maxRetries: 0 },
    );
  }

  /** A structured answer, streamed (its limit is too high for one response), with the SDK's client-side parse failure mapped to InvalidOutputError. */
  private async parse(req: JsonRequest<unknown>, params: Parameters<Anthropic["beta"]["messages"]["parse"]>[0]) {
    const stream = this.client.beta.messages.stream(params, jsonOptions(req));
    if (req.onProgress) stream.on("streamEvent", req.onProgress);
    try {
      return await stream.finalMessage();
    } catch (err) {
      // API and network failures are APIError subclasses; a bare AnthropicError here is the SDK failing to parse the output.
      if (err instanceof Anthropic.AnthropicError && !(err instanceof Anthropic.APIError)) {
        throw stream.currentMessage?.stop_reason === "max_tokens"
          ? cutOffError(JSON_MAX_TOKENS)
          : new InvalidOutputError(err.message);
      }
      throw err;
    }
  }
}
