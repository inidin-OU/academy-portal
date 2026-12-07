import { describe, expect, it } from "vitest";
import { headingsOf } from "@/help/handbooks";
import { fieldOf, remarkFields, summaryOf, type MdNode } from "./help-blocks";
import { sectionsOf } from "./help-sections";

const text = (value: string): MdNode => ({ type: "text", value });
const strong = (value: string): MdNode => ({ type: "strong", children: [text(value)] });
/** A list item of one paragraph, as remark makes it. */
const item = (...children: MdNode[]): MdNode => ({
  type: "listItem",
  children: [{ type: "paragraph", children }],
});
const list = (ordered: boolean, ...items: MdNode[]): MdNode => ({ type: "list", ordered, children: items });
/** The tree after the fields plugin. */
const run = (node: MdNode): MdNode => {
  const root = { type: "root", children: [node] };
  remarkFields()(root);
  return root.children[0] ?? node;
};

describe("the help's sections", () => {
  it("gives each section and heading the anchor the page's contents use", () => {
    const md =
      "Opening.\n\n## Fields and buttons\n\n- a\n\n## How to\n\n### Steps\n\n## Fields and buttons\n\n### Steps\n";
    const { intro, sections } = sectionsOf(md);
    expect(intro).toBe("Opening.\n");
    const ids = sections.flatMap((s) => [s.id, ...s.anchors]);
    expect(ids).toEqual(headingsOf(md).map((h) => h.id));
    expect(sections[2]?.before).toEqual({ "fields-and-buttons": 2, "how-to": 1, steps: 1 });
  });

  it("folds a section to its headings, its first sentence or the names of its list", () => {
    expect(summaryOf("\n### One\n\ntext\n\n### Two\n")).toBe("One · Two");
    expect(summaryOf("![x](/help/a.jpg)\n\nThe first one\nwraps here. The second.")).toBe("The first one wraps here.");
    expect(summaryOf("- **Search people:** by name.\n- **Mute:** now.\n- **Remove:** away.")).toBe(
      "Search people · Mute · Remove",
    );
    expect(
      summaryOf("Two kinds come together here:\n\n- **Attention**: what needs someone.\n- **Server**: the servers."),
    ).toBe("Two kinds come together here: Attention, Server");
    expect(summaryOf(":::tip\nNot this.\n:::\n\nThis.")).toBe("This.");
  });
});

describe("lists of fields", () => {
  it("knows an item by its bold name and colon, inside or after the bold", () => {
    expect(fieldOf(item(strong("Pool:"), text(" shared")))?.rest).toEqual([text("shared")]);
    expect(fieldOf(item(strong("Name"), text(": a name")))?.rest).toEqual([text("a name")]);
    expect(fieldOf(item(text("plain "), strong("bold"), text(" item")))).toBeNull();
  });

  it("turns a list of mostly fields into name and text, and leaves other lists alone", () => {
    const fields = run(
      list(false, item(strong("Mute:"), text(" now")), item(strong("Remove:"), text(" away")), item(text("else"))),
    );
    expect(fields.data?.hName).toBe("dl");
    const row = fields.children?.[0];
    expect(row?.children?.map((c) => c.data?.hName)).toEqual(["dt", "dd"]);
    expect(row?.children?.[0]?.children?.[0]?.value).toBe("Mute");
    expect(row?.children?.[1]?.children?.[0]?.value).toBe("now");
    expect(fields.children?.[2]?.children?.[0]?.data?.hProperties).toEqual({ className: ["help-field-wide"] });
    expect(
      run(list(false, item(text("one")), item(strong("Two:"), text(" two")), item(text("three")))).data,
    ).toBeUndefined();
    expect(
      run(list(true, item(strong("Open:"), text(" it")), item(strong("Close:"), text(" it")))).data,
    ).toBeUndefined();
  });
});
