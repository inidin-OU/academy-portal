import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InlineText, plainText } from "./inline-text";

/** A question's words with code, bold and italic, and nothing else read as markup (ADR 0594). */
describe("InlineText", () => {
  it("shows code, bold and italic, and leaves stars inside code alone", () => {
    const html = renderToStaticMarkup(<InlineText text={"What does `a**2` print, **x1**, *x2*?"} />);
    expect(html).toContain(">a**2</code>");
    expect(html).toContain("<strong>x1</strong>");
    expect(html).toContain("<em>x2</em>");
  });

  it("writes HTML as text", () => {
    const html = renderToStaticMarkup(<InlineText text={"<img src=x onerror=alert(1)> **b**"} />);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("reads aloud without the signs", () => {
    expect(plainText("Run `ls` **now** or *later*")).toBe("Run ls now or later");
  });
});
