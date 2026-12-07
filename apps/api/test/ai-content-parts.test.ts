import { describe, expect, it } from "vitest";
import { contentText } from "../src/ai/openai-compatible.js";

/** A model's answer as text, also when it comes as parts (Mistral's reasoning models, some gateways). */
describe("a message's content", () => {
  it("is the text as it is", () => {
    expect(contentText('{"verdict":"agrees"}')).toBe('{"verdict":"agrees"}');
  });

  it("is the text parts of a list, without the thinking", () => {
    expect(
      contentText([
        { type: "thinking", text: "Let me check the GNU server…" } as never,
        { type: "text", text: '{"verdict":' },
        { type: "text", text: '"agrees","note":""}' },
      ]),
    ).toBe('{"verdict":"agrees","note":""}');
  });

  it("is empty for nothing usable", () => {
    expect(contentText(null)).toBe("");
    expect(contentText(undefined)).toBe("");
    expect(contentText([{ type: "image_url" }, { type: "text", text: 42 }])).toBe("");
  });
});
