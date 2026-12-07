import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichText, tagsOf } from "./rich-text";

const html = (text: string, tags?: Parameters<typeof RichText>[0]["tags"]) =>
  renderToStaticMarkup(createElement(RichText, { text, tags }));

describe("RichText", () => {
  it("draws marked parts where the translation puts them, with line breaks", () => {
    expect(html("Room for every\n<em>way you learn.</em>", { em: (s) => createElement("em", null, s) })).toBe(
      "Room for every<br/><em>way you learn.</em>",
    );
    expect(
      html("Ich teile ihn mit <reviewer>Ada</reviewer>.", { reviewer: (s) => createElement("strong", null, s) }),
    ).toBe("Ich teile ihn mit <strong>Ada</strong>.");
  });
  it("keeps text escaped and shows the words of a tag it has no drawing for", () => {
    expect(html("<b>bold</b> & <script>x</script>")).toBe("bold &amp; x");
  });
  it("lists the marked parts of a text", () => {
    expect(tagsOf("I accept the <terms>terms</terms> and <b>more</b>")).toEqual(["b", "terms"]);
  });
});
