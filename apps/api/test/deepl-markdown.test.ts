import { describe, expect, it } from "vitest";
import { markdownParts } from "../src/integrations/deepl.js";

/** What DeepL gets to translate of a lesson text: words, not Markdown's signs (ADR 0556). */
const words = (part: string) => part.replace(/<x>[\s\S]*?<\/x>/g, "").replace(/<\/?[bi]>/g, "");

const lesson = [
  "## Washing hands",
  "",
  "**Germs** spread *fast*. See [the guide](https://example.org/guide) and `wash --all`.",
  "",
  "- Wet your hands",
  "- [x] Use **soap**",
  "1. Rinse",
  "",
  "> Clean hands save lives.",
  "",
  "| Step | Seconds |",
  "| --- | ---: |",
  "| Soap | 20 |",
  "",
  "```bash",
  "echo **kept**",
  "```",
  "",
  "A \\*star\\* and 2 * 3 * 4 and snake_case_name.",
].join("\n");

describe("Markdown for DeepL (ADR 0556)", () => {
  it("sends the words without heading, list, quote and table signs, bold and italic as tags", () => {
    const { parts } = markdownParts(lesson);
    const sent = parts.map(words).join("\n");
    expect(sent).not.toMatch(/\*\*|^\s*#|^\s*[-+]\s|^\s*\d+\.\s|\||^\s*&gt;/m);
    expect(sent).toContain("Washing hands");
    expect(sent).toContain("Clean hands save lives.");
    expect(parts.join("\n")).toContain("<b>Germs</b>");
    expect(parts.join("\n")).toContain("<i>fast</i>");
    expect(parts.join("\n")).toContain("<b>soap</b>");
    // Code blocks are not sent at all.
    expect(parts.join("\n")).not.toContain("echo");
  });

  it("puts an unchanged answer back exactly as it was written", () => {
    const { parts, join } = markdownParts(lesson);
    expect(join(parts)).toBe(lesson);
  });

  it("keeps bold and italic on the words DeepL moved them with, spaces outside the signs", () => {
    const { parts, join } = markdownParts("**Wash** your hands *now*.");
    expect(parts).toEqual(["<b>Wash</b> your hands <i>now</i>."]);
    expect(join(["Waschen Sie sich <i> jetzt</i> die <b>Hände </b>."])).toBe(
      "Waschen Sie sich  *jetzt* die **Hände** .",
    );
    expect(join(["<B>Händewaschen</B>"])).toBe("**Händewaschen**");
  });

  it("writes underscores as stars, which look the same", () => {
    const { parts, join } = markdownParts("__Bold__ and _italic_ but snake_case");
    expect(parts).toEqual(["<b>Bold</b> and <i>italic</i> but snake_case"]);
    expect(join(parts)).toBe("**Bold** and *italic* but snake_case");
  });

  it("leaves a table's pipes and rule and a list's signs to the answer as they were", () => {
    const { join } = markdownParts("| A | B |\n| --- | --- |\n| 1 | 2 |\n\n- one\n- two");
    const translated = [
      "<x>| </x>X<x> | </x>Y<x> |</x>\n<x>| --- | --- |</x>\n<x>| </x>1<x> | </x>2<x> |</x>",
      "<x>- </x>eins\n<x>- </x>zwei",
    ];
    expect(join(translated)).toBe("| X | Y |\n| --- | --- |\n| 1 | 2 |\n\n- eins\n- zwei");
  });

  it("translates a picture's description and keeps its address (ADR 0562)", () => {
    const url =
      "/v1/lesson-pictures/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/AAAAAAAAAAAAAAAA.jpg";
    const { parts, join } = markdownParts(`![A clean sink](${url})`);
    expect(parts).toHaveLength(1);
    expect(words(parts[0] ?? "")).toBe("A clean sink");
    expect(join([`<x>![</x>Ein sauberes Waschbecken<x>](${url})</x>`])).toBe(`![Ein sauberes Waschbecken](${url})`);
    expect(join(parts)).toBe(`![A clean sink](${url})`);
  });
});
