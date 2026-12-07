import { describe, expect, it } from "vitest";
import {
  applyEdit,
  codeBlock,
  continueList,
  link,
  linkAllowed,
  picture,
  pictureAlt,
  table,
  toggleInline,
  toggleLines,
  type Edit,
  type Selection,
} from "./markdown-format";

/** The text with "[" and "]" marking the selection ("|" for a cursor), as a person sees it. */
function parse(marked: string): { text: string; sel: Selection } {
  const cursor = marked.indexOf("|");
  if (cursor >= 0) return { text: marked.replace("|", ""), sel: { start: cursor, end: cursor } };
  const start = marked.indexOf("[");
  const end = marked.indexOf("]") - 1;
  return { text: marked.replace("[", "").replace("]", ""), sel: { start, end } };
}
function show(text: string, edit: Edit): string {
  const out = applyEdit(text, edit);
  const { start, end } = edit.select;
  return start === end
    ? `${out.slice(0, start)}|${out.slice(start)}`
    : `${out.slice(0, start)}[${out.slice(start, end)}]${out.slice(end)}`;
}
const run = (marked: string, f: (text: string, sel: Selection) => Edit) => {
  const { text, sel } = parse(marked);
  return show(text, f(text, sel));
};

describe("bold, italic and code (ADR 0556)", () => {
  it("wraps the selected words and keeps them selected", () => {
    expect(run("a [word] b", (t, s) => toggleInline(t, s, "bold"))).toBe("a **[word]** b");
    expect(run("a [word] b", (t, s) => toggleInline(t, s, "italic"))).toBe("a *[word]* b");
    expect(run("a [word] b", (t, s) => toggleInline(t, s, "code"))).toBe("a `[word]` b");
  });
  it("keeps the selection's spaces outside the markers", () => {
    expect(run("a[ word ]b", (t, s) => toggleInline(t, s, "bold"))).toBe("a **[word]** b");
  });
  it("takes the markers away again, outside or inside the selection", () => {
    expect(run("a **[word]** b", (t, s) => toggleInline(t, s, "bold"))).toBe("a [word] b");
    expect(run("a [**word**] b", (t, s) => toggleInline(t, s, "bold"))).toBe("a [word] b");
    expect(run("a *[word]* b", (t, s) => toggleInline(t, s, "italic"))).toBe("a [word] b");
  });
  it("does not read bold as italic", () => {
    expect(run("a **[word]** b", (t, s) => toggleInline(t, s, "italic"))).toBe("a ***[word]*** b");
  });
  it("puts the cursor between new markers when nothing is selected", () => {
    expect(run("a |b", (t, s) => toggleInline(t, s, "bold"))).toBe("a **|**b");
  });
});

describe("headings, lists and quotes", () => {
  it("makes the cursor's line a heading and keeps the cursor in its text", () => {
    expect(run("Intro\nTi|tle\nmore", (t, s) => toggleLines(t, s, "heading"))).toBe("Intro\n## Ti|tle\nmore");
  });
  it("changes the level of a heading, and takes it away at the same level", () => {
    expect(run("## Ti|tle", (t, s) => toggleLines(t, s, "subheading"))).toBe("### Ti|tle");
    expect(run("## Ti|tle", (t, s) => toggleLines(t, s, "heading"))).toBe("Ti|tle");
  });
  it("replaces a list or quote marker with a heading, and a heading with a list", () => {
    expect(run("- Pu|nkt", (t, s) => toggleLines(t, s, "subheading"))).toBe("### Pu|nkt");
    expect(run("> Sa|id", (t, s) => toggleLines(t, s, "heading"))).toBe("## Sa|id");
    expect(run("## Ti|tle", (t, s) => toggleLines(t, s, "bullet"))).toBe("- Ti|tle");
  });
  it("makes every selected line an item and numbers them; empty lines stay", () => {
    expect(run("[one\ntwo\n\nthree]", (t, s) => toggleLines(t, s, "bullet"))).toBe("[- one\n- two\n\n- three]");
    expect(run("[one\ntwo]", (t, s) => toggleLines(t, s, "numbered"))).toBe("[1. one\n2. two]");
  });
  it("turns one kind of list into the other, and takes a list away", () => {
    expect(run("[- one\n- two]", (t, s) => toggleLines(t, s, "numbered"))).toBe("[1. one\n2. two]");
    expect(run("[1. one\n2. two]", (t, s) => toggleLines(t, s, "numbered"))).toBe("[one\ntwo]");
  });
  it("quotes lines", () => {
    expect(run("[said\nthis]", (t, s) => toggleLines(t, s, "quote"))).toBe("[> said\n> this]");
    expect(run("[> said\n> this]", (t, s) => toggleLines(t, s, "quote"))).toBe("[said\nthis]");
  });
});

describe("blocks", () => {
  it("puts a code block on lines of its own with empty lines around it", () => {
    expect(run("Text [x = 1] more", codeBlock)).toBe("```\n[Text x = 1 more]\n```\n");
    expect(run("Before\nTe[x]t\nAfter", codeBlock)).toBe("Before\n\n```\n[Text]\n```\n\nAfter");
    expect(run("Text\n|", codeBlock)).toBe("Text\n\n```\n|\n```\n");
  });
  it("uses another fence when the code holds one", () => {
    expect(run("[```js]", codeBlock)).toBe("~~~\n[```js]\n~~~\n");
  });
  it("adds a table after the selection, the first header selected", () => {
    expect(run("Before|", (t, s) => table(t, s, (n) => `Column ${n}`))).toBe(
      "Before\n\n| [Column 1] | Column 2 |\n| --- | --- |\n|  |  |\n",
    );
  });
});

describe("links", () => {
  it("links the selected words, or the address itself", () => {
    expect(run("see [the docs] now", (t, s) => link(t, s, "https://example.org/a"))).toBe(
      "see [[the docs]](https://example.org/a) now",
    );
    expect(run("see | now", (t, s) => link(t, s, "https://example.org"))).toBe(
      "see [[https://example.org]](https://example.org) now",
    );
  });
  it("keeps brackets, spaces and parentheses from breaking the link", () => {
    const text = "a [b] c";
    expect(applyEdit(text, link(text, { start: 0, end: text.length }, "https://example.org/x (1)"))).toBe(
      "[a b c](https://example.org/x%20%281%29)",
    );
  });
  it("lets through web and mail addresses only, in any case", () => {
    for (const ok of ["https://example.org", "HTTP://example.org/a?b=1", "mailto:someone@example.org"])
      expect(linkAllowed(ok)).toBe(true);
    for (const bad of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<b>x</b>",
      "vbscript:x",
      "ftp://example.org",
      "//example.org",
      "example.org",
      "https://a b",
    ]) {
      expect(linkAllowed(bad), bad).toBe(false);
    }
  });
});

describe("Enter in a list", () => {
  const enter = (marked: string) => {
    const { text, sel } = parse(marked);
    const edit = continueList(text, sel);
    return edit ? show(text, edit) : null;
  };
  it("continues bullets, numbers and quotes", () => {
    expect(enter("- one|")).toBe("- one\n- |");
    expect(enter("  * one|")).toBe("  * one\n  * |");
    expect(enter("1. one\n2. two|")).toBe("1. one\n2. two\n3. |");
    expect(enter("> said|")).toBe("> said\n> |");
    expect(enter("- [x] done|")).toBe("- [x] done\n- [ ] |");
  });
  it("ends the list on an empty item", () => {
    expect(enter("- one\n- |")).toBe("- one\n|");
  });
  it("is a normal Enter elsewhere: plain lines, inside code, before the marker", () => {
    expect(enter("plain|")).toBeNull();
    expect(enter("```\n- code|")).toBeNull();
    expect(enter("|- one")).toBeNull();
  });
});

describe("a picture (ADR 0562)", () => {
  const url = "/v1/lesson-pictures/o/c/AAAAAAAAAAAAAAAA.jpg";
  it("goes on a line of its own where the cursor is, its description selected", () => {
    expect(run("Before|after", (t, s) => picture(t, s, "A sink", url))).toBe(`Before\n\n![[A sink]](${url})\n\nafter`);
    expect(run("|", (t, s) => picture(t, s, "A sink", url))).toBe(`![[A sink]](${url})\n`);
  });
  it("keeps a description Markdown can't end early: one line, no brackets, at most 250 signs", () => {
    expect(pictureAlt(" A [big]\n sink \\ ")).toBe("A big sink");
    expect(pictureAlt("x".repeat(300))).toHaveLength(250);
    // Only decoration: no description, the cursor where one would go.
    expect(run("|", (t, s) => picture(t, s, "", url))).toBe(`![|](${url})\n`);
  });
});
