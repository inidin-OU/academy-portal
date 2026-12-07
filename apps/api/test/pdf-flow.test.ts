import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import sharp from "sharp";
import { markdownBlocks, pdf, tableCells } from "../src/commons/pdf-flow.js";

// A lesson's Markdown in the course's PDF script: tables, code and nested lists no longer come out as raw text.

const LESSON = [
  "## Ports",
  "",
  "| Service | Port | Note |",
  "| --- | ---: | --- |",
  "| HTTP | 80 | plain |",
  "| HTTPS | 443 | `a \\| b` |",
  "",
  "```yaml",
  "services:",
  "  web:",
  "\timage: nginx",
  "```",
  "",
  "1. Install",
  "   the package first",
  "2. Configure",
  "   - the host",
  "     - its port",
  "   - the user",
  "3. Start",
].join("\n");

describe("the PDF script's Markdown", () => {
  it("finds tables, code blocks and lists with their levels and numbers", () => {
    const blocks = markdownBlocks(LESSON);
    expect(blocks.filter((b) => b.kind !== "space")).toEqual([
      { kind: "heading", level: 2, text: "Ports" },
      {
        kind: "table",
        header: ["Service", "Port", "Note"],
        rows: [
          ["HTTP", "80", "plain"],
          ["HTTPS", "443", "`a | b`"],
        ],
      },
      { kind: "code", lines: ["services:", "  web:", "    image: nginx"] },
      { kind: "item", level: 0, number: "1.", text: "Install the package first" },
      { kind: "item", level: 0, number: "2.", text: "Configure" },
      { kind: "item", level: 1, number: "", text: "the host" },
      { kind: "item", level: 2, number: "", text: "its port" },
      { kind: "item", level: 1, number: "", text: "the user" },
      { kind: "item", level: 0, number: "3.", text: "Start" },
    ]);
  });

  it("reads a table row with or without its outer bars", () => {
    expect(tableCells("| a | b |")).toEqual(["a", "b"]);
    expect(tableCells("a | b")).toEqual(["a", "b"]);
    expect(tableCells("| x \\| y | z |")).toEqual(["x | y", "z"]);
  });

  it("keeps a code block open to the end when its fence is missing, and a lone bar line as text", () => {
    expect(markdownBlocks("```\nlet a = 1;")).toEqual([{ kind: "code", lines: ["let a = 1;"] }]);
    expect(markdownBlocks("a | b")).toEqual([{ kind: "paragraph", text: "a | b" }]);
  });

  it("lays out a long lesson with all of them over several pages", async () => {
    const long = Array.from({ length: 12 }, () => LESSON).join("\n\n");
    const bytes = await pdf((flow) => flow.markdown(long));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("embeds a lesson picture on a line of its own, its description beneath; another stays words (ADR 0562)", async () => {
    const own = "/v1/lesson-pictures/o/c/AAAAAAAAAAAAAAAA.jpg";
    const other = "/v1/lesson-pictures/o/x/BBBBBBBBBBBBBBBB.png";
    const text = `Intro

![A clean sink](${own})

![Not ours](${other})

After ![inline](${own}) words.`;
    expect(markdownBlocks(text).filter((b) => b.kind === "image")).toEqual([
      { kind: "image", alt: "A clean sink", url: own },
      { kind: "image", alt: "Not ours", url: other },
    ]);
    const jpeg = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#3366cc" } })
      .jpeg()
      .toBuffer();
    const bytes = await pdf((flow) => flow.markdown(text), false, new Map([[own, jpeg]]));
    const doc = await PDFDocument.load(bytes);
    const page = doc.getPage(0);
    const images = page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    expect(images?.keys()).toHaveLength(1);
  });
});
