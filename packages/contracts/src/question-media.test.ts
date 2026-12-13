import { describe, expect, it } from "vitest";
import { codeBesideQuestion } from "./question-media";

/** Code the factory or the AI writes into a question goes beside it, highlighted (ADR 0599). */
describe("codeBesideQuestion", () => {
  it("takes the first code block out of the words, with its language", () => {
    const written = "What does this print?\n\n```python\nprint(2 ** 3)\n```\n\nChoose one.";
    expect(codeBesideQuestion(written)).toEqual({
      prompt: "What does this print?\n\nChoose one.",
      media: { kind: "code", language: "python", code: "print(2 ** 3)" },
    });
  });

  it("keeps a longer fence's inner backticks and a block without a language", () => {
    const written = "Which line fails?\n````\nlet a = `x`;\n```\n````";
    expect(codeBesideQuestion(written).media).toEqual({ kind: "code", language: "", code: "let a = `x`;\n```" });
  });

  it("leaves words without a code block, and a question that is only code, as they are", () => {
    expect(codeBesideQuestion("What is `ls`?")).toEqual({ prompt: "What is `ls`?" });
    const only = "```sh\nls -la\n```";
    expect(codeBesideQuestion(only)).toEqual({ prompt: only });
  });
});
