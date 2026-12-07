/** Serialized lab-log boundaries using ordinary synthetic chat content. */
import { describe, expect, it } from "vitest";
import { boundedLabContent, MAX_LAB_LOG_BYTES } from "../src/labs/model-log-content.js";

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const message = (content: string) => ({ role: "user", content });
const one = (text: string) => ({ request: { messages: [message(text)] }, response: { ok: true } });

describe("bounded sealed lab content", () => {
  it("preserves an exact fit and marks one large UTF-8 message", () => {
    const exact = one("a".repeat(MAX_LAB_LOG_BYTES - bytes(one(""))));
    expect(bytes(exact)).toBe(MAX_LAB_LOG_BYTES);
    expect(boundedLabContent(exact)).toBe(exact);

    const input = one("苗".repeat(340_000));
    const result = boundedLabContent(input);
    expect(bytes(result)).toBeLessThanOrEqual(MAX_LAB_LOG_BYTES);
    expect(result.request).toMatchObject({
      truncated: true,
      dropped: 0,
      messages: [
        { role: "user", truncated: true, originalBytes: bytes(input.request.messages[0]), content: "苗".repeat(240) },
      ],
    });
    expect(result.response).toEqual(input.response);
  });

  it("preserves a contiguous recent history in chronological order", () => {
    const messages = ["one", "two", "three", "four"].map((id) => message(id + "x".repeat(260_000)));
    const result = boundedLabContent({ request: { messages }, response: { ok: true } });
    expect(bytes(result)).toBeLessThanOrEqual(MAX_LAB_LOG_BYTES);
    expect(result.request).toEqual({ truncated: true, dropped: 1, messages: messages.slice(1) });
    expect(messages).toHaveLength(4);
  });

  it("marks oversized tools and the reply separately and preserves the small fields", () => {
    const examples = ["sample".repeat(170_000)];
    const tools = [{ type: "function", function: { name: "notes", parameters: { examples } } }];
    const reply = { choices: [{ message: { role: "assistant", content: "Antwort ".repeat(130_000) } }] };
    const messages = [message("Please summarize these notes.")];
    const result = boundedLabContent({ request: { messages, tools, tool_choice: "auto" }, response: reply });
    expect(bytes(result)).toBeLessThanOrEqual(MAX_LAB_LOG_BYTES);
    expect(result.request).toMatchObject({
      truncated: true,
      dropped: 0,
      messages,
      tool_choice: "auto",
      tools: { truncated: true, originalBytes: bytes(tools) },
    });
    expect(result.response).toMatchObject({ truncated: true, originalBytes: bytes(reply) });
  });
});
