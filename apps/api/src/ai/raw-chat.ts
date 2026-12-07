import { z } from "zod";
import type { RunInfo } from "./run-info.js";
import type { ServedBy, Usage } from "./provider.js";

/**
 * The OpenAI dialect of the workplace lab's agent (ADR 0550): a chat-completions request with tools, as
 * the agent in a lab session sends it through the node. Only these fields go on to a provider: unknown
 * ones (web search, audio, stored completions, metadata) are dropped, so the gateway is never more than
 * a chat with tools. Pictures only as data URLs, so a provider never fetches an address the agent chose.
 */

/** The most output tokens a call may ask for (S4), and what it gets when it names none. */
export const RAW_OUTPUT_LIMIT = 16_000;
export const RAW_OUTPUT_DEFAULT = 4_096;

const text = z.string().max(1_000_000);
const TextPart = z.object({ type: z.literal("text"), text });
const ImagePart = z.object({
  type: z.literal("image_url"),
  image_url: z.object({
    url: z
      .string()
      .max(8_000_000)
      .regex(/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/, "pictures only as data URLs"),
    detail: z.enum(["auto", "low", "high"]).optional(),
  }),
});
const TextContent = z.union([text, z.array(TextPart).max(200)]);
const name = z.string().max(64).optional();

const ToolCall = z.object({
  id: z.string().min(1).max(200),
  type: z.literal("function"),
  function: z.object({ name: z.string().min(1).max(128), arguments: z.string().max(1_000_000) }),
});

const Message = z.union([
  z.object({ role: z.enum(["system", "developer"]), content: TextContent, name }),
  z.object({
    role: z.literal("user"),
    content: z.union([text, z.array(z.union([TextPart, ImagePart])).max(200)]),
    name,
  }),
  z.object({
    role: z.literal("assistant"),
    content: TextContent.nullable().optional(),
    tool_calls: z.array(ToolCall).max(128).optional(),
    name,
  }),
  z.object({ role: z.literal("tool"), tool_call_id: z.string().min(1).max(200), content: TextContent }),
]);

const FunctionTool = z.object({
  type: z.literal("function"),
  function: z.object({
    name: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "tool names: letters, digits, _ and -, up to 64"),
    description: z.string().max(8_000).optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
    strict: z.boolean().nullable().optional(),
  }),
});

const ToolChoice = z.union([
  z.enum(["auto", "none", "required"]),
  z.object({ type: z.literal("function"), function: z.object({ name: z.string().max(64) }) }),
]);

const ResponseFormat = z.union([
  z.object({ type: z.literal("text") }),
  z.object({ type: z.literal("json_object") }),
  z.object({
    type: z.literal("json_schema"),
    json_schema: z.object({
      name: z.string().max(64),
      description: z.string().max(2_000).optional(),
      schema: z.record(z.string(), z.unknown()).optional(),
      strict: z.boolean().nullable().optional(),
    }),
  }),
]);

export const RawChatBody = z.object({
  /** A role, not a provider's model (S1): standard, fast or reasoning; anything else is standard. */
  model: z.string().max(200).optional(),
  messages: z.array(Message).min(1).max(2_000),
  tools: z.array(FunctionTool).max(128).optional(),
  tool_choice: ToolChoice.optional(),
  parallel_tool_calls: z.boolean().optional(),
  stream: z.boolean().optional(),
  stream_options: z.object({ include_usage: z.boolean().optional() }).optional(),
  max_tokens: z.number().int().min(1).optional(),
  max_completion_tokens: z.number().int().min(1).optional(),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  stop: z.union([z.string().max(200), z.array(z.string().max(200)).max(4)]).optional(),
  response_format: ResponseFormat.optional(),
  seed: z.number().int().optional(),
  presence_penalty: z.number().min(-2).max(2).optional(),
  frequency_penalty: z.number().min(-2).max(2).optional(),
});
export type RawChatBody = z.infer<typeof RawChatBody>;
export type RawMessage = RawChatBody["messages"][number];

export const LAB_MODEL_ROLES = ["standard", "fast", "reasoning"] as const;
export type LabModelRole = (typeof LAB_MODEL_ROLES)[number];
/** The role a request names; an unknown one is the standard model (S4). */
export const roleOf = (model: string | undefined): LabModelRole =>
  (LAB_MODEL_ROLES as readonly string[]).includes(model ?? "") ? (model as LabModelRole) : "standard";

/** The output tokens a call gets: what it asked for, at most the limit. */
export const outputTokens = (body: RawChatBody): number =>
  Math.min(body.max_completion_tokens ?? body.max_tokens ?? RAW_OUTPUT_DEFAULT, RAW_OUTPUT_LIMIT);

/** The body for an OpenAI-compatible provider: without the role and the token fields the provider sets itself. */
export function openAiBody(body: RawChatBody): Record<string, unknown> {
  const out: Record<string, unknown> = { ...body };
  for (const key of ["model", "max_tokens", "max_completion_tokens", "stream_options"]) delete out[key];
  return out;
}

/** A message's text parts as one text. */
export const partsText = (content: string | { type: string; text?: string }[] | null | undefined): string =>
  typeof content === "string"
    ? content
    : (content ?? []).map((p) => (p.type === "text" && typeof p.text === "string" ? p.text : "")).join("");

export interface ToolCallOut {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/** OpenAI's chat completion, as the agent gets it (also the stream's parts put together). */
export interface ChatCompletion {
  id: string;
  object: "chat.completion";
  created: number;
  model: string;
  choices: {
    index: number;
    message: { role: "assistant"; content: string | null; tool_calls?: ToolCallOut[]; refusal?: string | null };
    finish_reason: string | null;
  }[];
  /** `cost`: what the call cost in euros, added by the lab AI gateway (ADR 0550, B1); the agent shows it. */
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number; cost?: number };
}

/** One part of a streamed answer in OpenAI's form. */
export interface ChatChunk {
  id?: string;
  object?: string;
  created?: number;
  model?: string;
  choices?: {
    index?: number;
    delta?: {
      role?: string;
      content?: string | null;
      refusal?: string | null;
      tool_calls?: { index: number; id?: string; type?: string; function?: { name?: string; arguments?: string } }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: OpenAiUsage | null;
}

export interface OpenAiUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  /** Euros, from the lab AI gateway (ADR 0550). */
  cost?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

export interface RawChatRequest {
  body: RawChatBody;
  /** Output tokens for this call (outputTokens). */
  maxTokens: number;
  signal?: AbortSignal;
  /** With `stream`: each part as it comes, in OpenAI's form. */
  onChunk?: (chunk: ChatChunk) => void;
}

export interface RawChatResult {
  completion: ChatCompletion;
  model: string;
  usage: Usage;
  stopReason: string | null;
  servedBy?: ServedBy;
  run?: RunInfo;
}

/** No model of the task speaks this dialect (Gemini in stage 1). */
export class RawChatUnsupportedError extends Error {
  constructor() {
    super("no model of this task takes tool calls in the lab's OpenAI dialect");
  }
}

export const usageOf = (u?: OpenAiUsage | null): Usage => {
  const cached = u?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    inputTokens: (u?.prompt_tokens ?? 0) - cached,
    outputTokens: u?.completion_tokens ?? 0,
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
  };
};

/** Usage in OpenAI's words: the prompt counts every input token, cached or not. */
export const openAiUsage = (u: Usage): ChatCompletion["usage"] => {
  const prompt = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  return { prompt_tokens: prompt, completion_tokens: u.outputTokens, total_tokens: prompt + u.outputTokens };
};

/** Puts a streamed answer's parts together into one completion, for the log. */
export class CompletionBuilder {
  id = "";
  model = "";
  created = Math.floor(Date.now() / 1000);
  private content = "";
  private refusal = "";
  private readonly calls: ToolCallOut[] = [];
  finish: string | null = null;
  usage: Usage | null = null;

  add(chunk: ChatChunk): void {
    if (chunk.id) this.id = chunk.id;
    if (chunk.model) this.model = chunk.model;
    if (chunk.created) this.created = chunk.created;
    if (chunk.usage) this.usage = usageOf(chunk.usage);
    for (const choice of chunk.choices ?? []) {
      if (typeof choice.delta?.content === "string") this.content += choice.delta.content;
      if (typeof choice.delta?.refusal === "string") this.refusal += choice.delta.refusal;
      for (const t of choice.delta?.tool_calls ?? []) this.toolPart(t);
      if (choice.finish_reason) this.finish = choice.finish_reason;
    }
  }

  private toolPart(
    t: NonNullable<NonNullable<NonNullable<ChatChunk["choices"]>[number]["delta"]>["tool_calls"]>[number],
  ) {
    const call = (this.calls[t.index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
    if (t.id) call.id = t.id;
    if (t.function?.name) call.function.name += t.function.name;
    if (t.function?.arguments) call.function.arguments += t.function.arguments;
  }

  completion(fallbackModel: string): ChatCompletion {
    const calls = this.calls.filter(Boolean);
    return {
      id: this.id || "chatcmpl-lab",
      object: "chat.completion",
      created: this.created,
      model: this.model || fallbackModel,
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: this.content || (calls.length ? null : ""),
            ...(calls.length ? { tool_calls: calls } : {}),
            ...(this.refusal ? { refusal: this.refusal } : {}),
          },
          finish_reason: this.finish,
        },
      ],
      usage: openAiUsage(this.usage ?? usageOf(null)),
    };
  }
}
