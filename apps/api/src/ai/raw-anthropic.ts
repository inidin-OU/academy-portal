import type Anthropic from "@anthropic-ai/sdk";
import type { Usage } from "./provider.js";
import {
  CompletionBuilder,
  openAiUsage,
  partsText,
  type ChatChunk,
  type ChatCompletion,
  type RawChatBody,
  type RawChatRequest,
  type RawChatResult,
  type RawMessage,
  type ToolCallOut,
} from "./raw-chat.js";

/**
 * The lab's OpenAI dialect on Claude (ADR 0550): messages, tools, tool calls and tool results
 * translated both ways. System and developer messages become the system text; tool results go back as
 * `tool_result` blocks of a user turn; turns of the same side are put together, as the API wants them.
 * No thinking: the OpenAI dialect has no way to hand thinking blocks back with the tool results.
 */

type Block = Anthropic.ContentBlockParam;
type MediaType = Anthropic.Base64ImageSource["media_type"];

const DATA_URL = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/;

function userBlocks(content: Extract<RawMessage, { role: "user" }>["content"]): Block[] {
  if (typeof content === "string") return content ? [{ type: "text", text: content }] : [];
  return content.flatMap((p): Block[] => {
    if (p.type === "text") return p.text ? [{ type: "text", text: p.text }] : [];
    const m = DATA_URL.exec(p.image_url.url);
    return m ? [{ type: "image", source: { type: "base64", media_type: m[1] as MediaType, data: m[2] ?? "" } }] : [];
  });
}

/** A tool call's arguments as the object Claude takes; arguments that aren't a JSON object go as `{}`. */
function toolInput(args: string): Record<string, unknown> {
  try {
    const v = JSON.parse(args) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function assistantBlocks(m: Extract<RawMessage, { role: "assistant" }>): Block[] {
  const said = partsText(m.content);
  return [
    ...(said ? [{ type: "text" as const, text: said }] : []),
    ...(m.tool_calls ?? []).map((c): Block => ({
      type: "tool_use",
      id: c.id,
      name: c.function.name,
      input: toolInput(c.function.arguments),
    })),
  ];
}

function toolChoice(body: RawChatBody): { tool_choice?: Anthropic.ToolChoice } {
  const c = body.tool_choice;
  const parallel = body.parallel_tool_calls === false ? { disable_parallel_tool_use: true } : {};
  if (!body.tools?.length || c === undefined || c === "auto")
    return body.tools?.length && body.parallel_tool_calls === false
      ? { tool_choice: { type: "auto", ...parallel } }
      : {};
  if (c === "none") return { tool_choice: { type: "none" } };
  if (c === "required") return { tool_choice: { type: "any", ...parallel } };
  return { tool_choice: { type: "tool", name: c.function.name, ...parallel } };
}

/** The request for Claude's Messages API. */
export function toAnthropic(
  body: RawChatBody,
  model: string,
  maxTokens: number,
): Anthropic.MessageCreateParamsNonStreaming {
  const system: string[] = [];
  const messages: Anthropic.MessageParam[] = [];
  const push = (role: "user" | "assistant", blocks: Block[]) => {
    if (!blocks.length) return;
    const last = messages.at(-1);
    if (last?.role === role) (last.content as Block[]).push(...blocks);
    else messages.push({ role, content: blocks });
  };
  for (const m of body.messages) {
    if (m.role === "system" || m.role === "developer") system.push(partsText(m.content));
    else if (m.role === "user") push("user", userBlocks(m.content));
    else if (m.role === "assistant") push("assistant", assistantBlocks(m));
    else if (m.role === "tool")
      push("user", [{ type: "tool_result", tool_use_id: m.tool_call_id, content: partsText(m.content) }]);
  }
  const stop = typeof body.stop === "string" ? [body.stop] : body.stop;
  return {
    model,
    max_tokens: maxTokens,
    messages,
    ...(system.some(Boolean) ? { system: system.filter(Boolean).join("\n\n") } : {}),
    ...(body.tools?.length
      ? {
          tools: body.tools.map((t) => ({
            name: t.function.name,
            ...(t.function.description ? { description: t.function.description } : {}),
            input_schema: { type: "object" as const, ...t.function.parameters },
          })),
        }
      : {}),
    ...toolChoice(body),
    // Claude takes a temperature up to 1, and not together with top_p.
    ...(body.temperature !== undefined
      ? { temperature: Math.min(1, body.temperature) }
      : body.top_p !== undefined
        ? { top_p: body.top_p }
        : {}),
    ...(stop?.length ? { stop_sequences: stop } : {}),
  };
}

const FINISH: Record<string, string> = {
  end_turn: "stop",
  stop_sequence: "stop",
  pause_turn: "stop",
  max_tokens: "length",
  model_context_window_exceeded: "length",
  tool_use: "tool_calls",
  refusal: "content_filter",
};
export const finishOf = (reason: string | null | undefined): string | null =>
  reason ? (FINISH[reason] ?? "stop") : null;

const usageFrom = (u: Partial<Anthropic.Usage> | Anthropic.MessageDeltaUsage): Usage => ({
  inputTokens: u.input_tokens ?? 0,
  outputTokens: u.output_tokens ?? 0,
  cacheReadTokens: u.cache_read_input_tokens ?? 0,
  cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
});

/** Claude's whole answer as OpenAI's chat completion. */
export function fromAnthropic(message: Anthropic.Message): RawChatResult {
  let text = "";
  const calls: ToolCallOut[] = [];
  for (const b of message.content) {
    if (b.type === "text") text += b.text;
    else if (b.type === "tool_use")
      calls.push({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input) } });
  }
  const usage = usageFrom(message.usage);
  const completion: ChatCompletion = {
    id: `chatcmpl-${message.id}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: message.model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: text || (calls.length ? null : ""),
          ...(calls.length ? { tool_calls: calls } : {}),
        },
        finish_reason: finishOf(message.stop_reason),
      },
    ],
    usage: openAiUsage(usage),
  };
  return { completion, model: message.model, usage, stopReason: finishOf(message.stop_reason) };
}

/** Claude's stream as OpenAI's chunks, handed on as they come and put together for the log. */
export class AnthropicChunks {
  private readonly built = new CompletionBuilder();
  private id = "chatcmpl-lab";
  private model: string;
  private readonly created = Math.floor(Date.now() / 1000);
  /** Claude's content block index → the OpenAI tool call's index. */
  private readonly tools = new Map<number, number>();
  private usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  private stop: string | null = null;

  constructor(
    private readonly req: Pick<RawChatRequest, "onChunk" | "body">,
    model: string,
  ) {
    this.model = model;
  }

  private emit(delta: NonNullable<NonNullable<ChatChunk["choices"]>[number]["delta"]>, finish: string | null = null) {
    const chunk: ChatChunk = {
      id: this.id,
      object: "chat.completion.chunk",
      created: this.created,
      model: this.model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    };
    this.built.add(chunk);
    this.req.onChunk?.(chunk);
  }

  event(e: Anthropic.RawMessageStreamEvent): void {
    if (e.type === "message_start") {
      this.id = `chatcmpl-${e.message.id}`;
      this.model = e.message.model;
      this.usage = usageFrom(e.message.usage);
      this.emit({ role: "assistant", content: "" });
    } else if (e.type === "content_block_start" && e.content_block.type === "tool_use") {
      const index = this.tools.size;
      this.tools.set(e.index, index);
      const { id, name } = e.content_block;
      this.emit({ tool_calls: [{ index, id, type: "function", function: { name, arguments: "" } }] });
    } else if (e.type === "content_block_delta" && e.delta.type === "text_delta") {
      this.emit({ content: e.delta.text });
    } else if (e.type === "content_block_delta" && e.delta.type === "input_json_delta") {
      const index = this.tools.get(e.index);
      if (index !== undefined) this.emit({ tool_calls: [{ index, function: { arguments: e.delta.partial_json } }] });
    } else if (e.type === "message_delta") {
      this.stop = e.delta.stop_reason;
      // The output so far, counted again at each delta; input and cache as at the start unless given here.
      const u = usageFrom(e.usage);
      this.usage = { ...this.usage, outputTokens: u.outputTokens || this.usage.outputTokens };
    }
  }

  end(): RawChatResult {
    const finish = finishOf(this.stop) ?? "stop";
    this.emit({}, finish);
    const usage = openAiUsage(this.usage);
    if (this.req.body.stream_options?.include_usage)
      this.req.onChunk?.({
        id: this.id,
        object: "chat.completion.chunk",
        created: this.created,
        model: this.model,
        choices: [],
        usage,
      });
    this.built.usage = this.usage;
    const completion = this.built.completion(this.model);
    return { completion, model: this.model, usage: this.usage, stopReason: finish };
  }
}
