// The callout marker of lesson texts (ADR 0592): which quotes become boxes, and that the marker leaves their text.
import { describe, expect, it } from "vitest";
import { calloutKind, remarkCallouts } from "./markdown-callouts";

type N = {
  type: string;
  value?: string;
  children?: N[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
};

const quote = (...children: N[]): N => ({ type: "blockquote", children });
const para = (...children: N[]): N => ({ type: "paragraph", children });
const text = (value: string): N => ({ type: "text", value });
const run = (tree: N) => (remarkCallouts()(tree as never), tree);

describe("callouts in lesson texts", () => {
  it("knows the kinds in English and German, in any case", () => {
    expect(calloutKind("TIP")).toBe("tip");
    expect(calloutKind("Hinweis")).toBe("note");
    expect(calloutKind("ACHTUNG")).toBe("warning");
    expect(calloutKind("merke")).toBe("important");
    expect(calloutKind("whatever")).toBeNull();
  });

  it("marks a quote whose first line is a marker and takes the marker out", () => {
    const q = quote(para(text("[!TIP]\nFour random words are hard to guess.")));
    run({ type: "root", children: [q] });
    expect(q.data).toEqual({ hName: "aside", hProperties: { dataCallout: "tip" } });
    expect(q.children?.[0]?.children?.[0]?.value).toBe("Four random words are hard to guess.");
  });

  it("drops a first paragraph that was only the marker", () => {
    const q = quote(para(text("[!WARNING]")), para(text("Back up first.")));
    run({ type: "root", children: [q] });
    expect(q.data?.hProperties).toEqual({ dataCallout: "warning" });
    expect(q.children).toHaveLength(1);
    expect(q.children?.[0]?.children?.[0]?.value).toBe("Back up first.");
  });

  it("leaves other quotes, unknown markers and a marker not at the start as they are", () => {
    const plain = quote(para(text("Just a quote.")));
    const unknown = quote(para(text("[!SHOUT] loud")));
    const later = quote(para(text("Read [!NOTE] this")));
    run({ type: "root", children: [plain, unknown, later] });
    expect([plain.data, unknown.data, later.data]).toEqual([undefined, undefined, undefined]);
    expect(unknown.children?.[0]?.children?.[0]?.value).toBe("[!SHOUT] loud");
  });

  it("finds quotes inside lists", () => {
    const q = quote(para(text("[!NOTE]\nInside.")));
    run({ type: "root", children: [{ type: "list", children: [{ type: "listItem", children: [q] }] }] });
    expect(q.data?.hProperties).toEqual({ dataCallout: "note" });
  });
});
