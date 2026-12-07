import {
  CompletionBuilder,
  openAiUsage,
  partsText,
  type ChatChunk,
  type RawChatRequest,
  type RawChatResult,
} from "./raw-chat.js";

const MODEL = "fake-lab";

/**
 * The fake provider's answer to the lab's agent (ADR 0550), the same every time: after a person's turn
 * with tools offered it calls the first tool (`{"query":"…"}`); after a tool's result, or without tools,
 * it answers in text. Streamed in a few parts when asked.
 */
export function fakeRawChat(req: RawChatRequest): Promise<RawChatResult> {
  const { body } = req;
  const last = body.messages.at(-1) ?? { role: "user" as const, content: "" };
  const tool = body.tools?.[0];
  const callTool = !!tool && last.role === "user" && body.tool_choice !== "none";
  const said =
    last.role === "tool" ? "Done: the tool answered." : `Fake answer to: ${partsText(last.content as string)}`;
  const text = callTool ? "" : said.slice(0, Math.max(1, req.maxTokens * 4));
  const args = JSON.stringify({ query: partsText(last.content as string).slice(0, 200) });
  const usage = {
    inputTokens: Math.ceil(JSON.stringify(body.messages).length / 4),
    outputTokens: Math.ceil((text.length + (callTool ? args.length : 0)) / 4),
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const finish = callTool ? "tool_calls" : "stop";
  const base = { id: "chatcmpl-fake", object: "chat.completion.chunk", created: 0, model: MODEL };
  const chunks: ChatChunk[] = [
    { ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] },
    ...(callTool
      ? [
          {
            ...base,
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "call_fake_1",
                      type: "function",
                      function: { name: tool.function.name, arguments: args },
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          },
        ]
      : [text.slice(0, Math.ceil(text.length / 2)), text.slice(Math.ceil(text.length / 2))].map((piece) => ({
          ...base,
          choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
        }))),
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: finish }] },
  ];
  const built = new CompletionBuilder();
  for (const c of chunks) {
    built.add(c);
    if (body.stream) req.onChunk?.(c);
  }
  if (body.stream && body.stream_options?.include_usage)
    req.onChunk?.({ ...base, choices: [], usage: openAiUsage(usage) });
  built.usage = usage;
  return Promise.resolve({ completion: built.completion(MODEL), model: MODEL, usage, stopReason: finish });
}
