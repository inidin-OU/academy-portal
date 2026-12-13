import { describe, expect, it } from "vitest";
import { markdownToPlain, markdownWords } from "./markdown-plain";

/** A lesson text's words without Markdown (ADR 0556): for search, the AI's passages and word counts. */
describe("Markdown as plain text", () => {
  it("drops the signs of everything the editor writes and keeps the words", () => {
    const md = [
      "## Washing hands",
      "",
      "### Why",
      "",
      "**Germs** spread *fast*, ~~slowly~~ and __always__; see [the guide](https://example.org/guide).",
      "",
      "- Wet your hands",
      "- [x] Use soap",
      "1. Rinse",
      "2) Dry",
      "",
      "> Clean hands save lives.",
      "",
      "Run `wash --all` first.",
      "",
      "```bash",
      "echo **not bold** # stays",
      "```",
      "",
      "| Step | Seconds |",
      "| --- | ---: |",
      "| Soap | 20 |",
      "",
      "---",
      "",
      "![A sink](/v1/lesson-pictures/o/c/p.png) :mascot-happy: <b>bold</b> <https://example.org>",
    ].join("\n");
    expect(markdownToPlain(md)).toBe(
      [
        "Washing hands",
        "",
        "Why",
        "",
        "Germs spread fast, slowly and always; see the guide.",
        "",
        "Wet your hands",
        "Use soap",
        "Rinse",
        "Dry",
        "",
        "Clean hands save lives.",
        "",
        "Run wash --all first.",
        "",
        "echo **not bold** # stays",
        "",
        "Step · Seconds",
        "Soap · 20",
        "",
        "A sink bold https://example.org",
      ].join("\n"),
    );
  });

  it("leaves words with underscores and stars inside them alone", () => {
    expect(markdownToPlain("snake_case_name and 2 * 3 * 4")).toBe("snake_case_name and 2 * 3 * 4");
  });

  it("keeps escaped signs as the characters they stand for", () => {
    expect(markdownToPlain("\\*not italic\\* and a \\| pipe")).toBe("*not italic* and a | pipe");
  });

  it("keeps a table without outer pipes as rows", () => {
    expect(markdownToPlain("a | b\n--- | ---\n1 | 2")).toBe("a · b\n1 · 2");
  });

  it("counts the words a reader reads", () => {
    expect(markdownWords("## Title\n\n- **one** two\n\n| a | b |\n| --- | --- |")).toBe(5);
    expect(markdownWords("")).toBe(0);
  });

  it("drops a callout's marker but keeps its words (ADR 0592)", () => {
    expect(markdownToPlain("> [!TIP]\n> Four words.")).toBe("Four words.");
    expect(markdownToPlain("> [!WARNING] Back up first.")).toBe("Back up first.");
  });
});
