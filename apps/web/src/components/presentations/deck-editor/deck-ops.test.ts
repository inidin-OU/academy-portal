// Tests of the deck editor's pure operations (deck-ops.ts and assistant-ops.ts): where new items and
// slides go, deleting, copying and arranging, and the slide assistant's actions.
import { describe, expect, it } from "vitest";
import type { CanvasDeck, DeckFrame, DeckItem, RichNode, SlideAssistantAction } from "@academy/contracts";
import type { LayoutLabels } from "@/lib/deck";
import { applyAssistantTo, bodyDoc, markAi, putTable, putText } from "./assistant-ops";
import {
  centreOf,
  clickSteps,
  dragged,
  duplicateItem,
  fillSlot,
  insertItem,
  layered,
  newItem,
  newTable,
  pathMoved,
  pick,
  placedBox,
  removeItem,
  round,
  slideFrame,
  tableSized,
  titleOf,
  updateItem,
  withCell,
  withPresenterPlaces,
  zoomAround,
} from "./deck-ops";

const frame = (id: string, x = 0, extra: Partial<DeckFrame> = {}): DeckFrame => ({
  id,
  type: "frame",
  x,
  y: 0,
  w: 1600,
  h: 900,
  rotation: 0,
  title: id,
  notes: "",
  fill: "#e0f2fe",
  shape: "rect",
  ...extra,
});

const text = (id: string, x: number, y: number, parent?: string): DeckItem => ({
  id,
  type: "text",
  x,
  y,
  w: 200,
  h: 100,
  rotation: 0,
  text: "Hello",
  fontSize: 20,
  color: "#0f172a",
  align: "left",
  ...(parent ? { parent } : {}),
});

const deckOf = (items: DeckItem[], path: string[] = []): CanvasDeck => ({
  version: 1,
  items,
  path,
  background: "#ffffff",
});

const labels: LayoutLabels = { title: "Title", subtitle: "Subtitle", text: "Text", caption: "Caption", quote: "Quote" };
const untitled = (n: number) => `Slide ${n}`;
const centre = { x: 0, y: 0, span: 1000 };

describe("view", () => {
  it("has a centre of 1000 world units without a camera", () => {
    expect(centreOf(null, { w: 800, h: 600 })).toEqual({ x: 0, y: 0, span: 1000 });
    expect(centreOf({ x: 10, y: 20, scale: 2, rotation: 0 }, { w: 800, h: 600 })).toEqual({ x: 10, y: 20, span: 300 });
  });

  it("zooms around a point that stays where it is, within the limits", () => {
    const size = { w: 800, h: 600 };
    const z = zoomAround({ x: 0, y: 0, scale: 1, rotation: 0 }, size, 2, { x: 400, y: 300 });
    expect(z).toEqual({ x: 0, y: 0, scale: 2, rotation: 0 });
    expect(zoomAround({ x: 0, y: 0, scale: 40, rotation: 0 }, size, 2, { x: 0, y: 0 }).scale).toBe(50);
  });
});

describe("new slides and items", () => {
  it("puts a new slide beside the last slide of the path, in its size", () => {
    const f = slideFrame(deckOf([frame("a")], ["a"]), centre, "#fef3c7", untitled);
    expect(f).toMatchObject({ type: "frame", x: 1800, y: 0, w: 1600, h: 900, fill: "#fef3c7", title: "Slide 2" });
  });

  it("puts the first slide in the middle of the view", () => {
    const f = slideFrame(deckOf([]), centre, "#fef3c7", untitled);
    expect(f).toMatchObject({ x: -400, y: -225, w: 800, h: 450, title: "Slide 1" });
  });

  it("gives an item to the slide it lands on", () => {
    const { deck, opened } = insertItem(text("t", 100, 100), deckOf([frame("a")], ["a"]), false, () => frame("new"));
    expect(opened).toBeUndefined();
    expect(deck.items.find((i) => i.id === "t")?.parent).toBe("a");
  });

  it("gives content on no slide a new slide of its own, on the path", () => {
    const { deck, opened } = insertItem(text("t", 5000, 5000), deckOf([]), false, () => frame("new"));
    expect(opened?.id).toBe("new");
    expect(deck.path).toEqual(["new"]);
    const moved = deck.items.find((i) => i.id === "t")!;
    expect(moved.parent).toBe("new");
    expect(moved.x).toBe(700);
  });

  it("makes frames, texts and shapes in the middle of the view", () => {
    const look = { fill: "#fff", frameTitle: "F", text: "T" };
    expect(newItem("frame", centre, look)).toMatchObject({ type: "frame", w: 800, h: 450, title: "F" });
    expect(newItem("text", centre, look)).toMatchObject({ type: "text", w: 500, h: 150, fontSize: 50, text: "T" });
    expect(newItem("line", centre, look)).toMatchObject({ type: "shape", shape: "line", fill: null });
    expect(newTable(centre, (n) => `C${n}`)).toMatchObject({
      type: "table",
      rows: [
        ["C1", "C2", "C3"],
        ["", "", ""],
        ["", "", ""],
        ["", "", ""],
      ],
    });
  });

  it("places a box at a share of the view's width", () => {
    expect(placedBox(centre, 0.5, 0.5)).toMatchObject({ x: -250, y: -125, w: 500, h: 250 });
    expect(round(1.26)).toBe(1.3);
  });
});

describe("changing items", () => {
  it("updates an item and a table cell", () => {
    const d = deckOf([text("t", 0, 0)]);
    expect(updateItem(d, "t", { x: 5 }).items[0]!.x).toBe(5);
    const table = { ...newTable(centre, String), id: "tb" };
    const rows = (withCell(deckOf([table]), "tb", 1, 4, "x").items[0] as Extract<DeckItem, { type: "table" }>).rows;
    expect(rows[1]).toEqual(["", "", "", "", "x"]);
    expect(tableSized(table as Extract<DeckItem, { type: "table" }>, 2, 2)).toEqual({
      rows: [
        ["1", "2"],
        ["", ""],
      ],
      widths: undefined,
    });
  });

  it("fills a placeholder in its place", () => {
    const slot: DeckItem = { id: "s", type: "slot", x: 1, y: 2, w: 3, h: 4, rotation: 0, parent: "a", accept: "image" };
    const r = fillSlot(deckOf([slot]), "s", (box) => ({ ...box, type: "image", image: "i.png" }) as DeckItem)!;
    expect(r.deck.items).toHaveLength(1);
    expect(r.item).toMatchObject({ type: "image", x: 1, y: 2, w: 3, h: 4, parent: "a" });
    expect(fillSlot(deckOf([]), "s", (box) => box as DeckItem)).toBeNull();
  });

  it("deletes a slide with its content, its links and its place on the path", () => {
    const linked = { ...text("l", 5000, 0), link: "a" };
    const d = deckOf([frame("a"), text("t", 10, 10, "a"), linked], ["a"]);
    const { deck, gone } = removeItem(d, d.items[0]!);
    expect([...gone]).toEqual(["a", "t"]);
    expect(deck.items).toEqual([{ ...linked, link: undefined }]);
    expect(deck.path).toEqual([]);
  });

  it("copies a slide with its content beside it, onto the path", () => {
    const d = deckOf([frame("a"), text("t", 10, 10, "a")], ["a"]);
    const { deck, copy } = duplicateItem(d, d.items[0]!);
    expect(deck.items).toHaveLength(4);
    expect(deck.path).toEqual(["a", copy]);
    const content = deck.items[3]!;
    expect(content.parent).toBe(copy);
    expect(content.x).toBe(1770);
  });

  it("copies an item just above itself", () => {
    const d = deckOf([text("t", 0, 0), text("u", 0, 0)]);
    const { deck, copy } = duplicateItem(d, d.items[0]!);
    expect(deck.items.map((i) => i.id)).toEqual(["t", copy, "u"]);
  });

  it("moves an item up and down, but not below its own slide", () => {
    const d = deckOf([frame("a"), text("t", 10, 10, "a"), text("u", 0, 0)]);
    expect(layered(d, d.items[1]!, 1)!.items.map((i) => i.id)).toEqual(["a", "u", "t"]);
    expect(layered(d, d.items[1]!, -1)).toBeNull();
    expect(layered(d, d.items[2]!, 1)).toBeNull();
  });

  it("moves steps of the path", () => {
    const d = deckOf([], ["a", "b"]);
    expect(pathMoved(d, 0, 1)!.path).toEqual(["b", "a"]);
    expect(pathMoved(d, 0, -1)).toBeNull();
  });

  it("gives slides a place for the presenter once", () => {
    const d = withPresenterPlaces(deckOf([frame("a")], ["a"]), ["a"]);
    expect(d.items.filter((i) => i.type === "avatar")).toHaveLength(1);
    expect(withPresenterPlaces(d, ["a"])).toBe(d);
  });
});

describe("pointer", () => {
  const d = deckOf([frame("a"), text("t", 10, 10, "a")]);

  it("takes the whole slide with no slide open, the item on an open one", () => {
    expect(pick(d, null, d.items[1]!)).toBe(d.items[0]);
    expect(pick(d, "a", d.items[1]!)).toBe(d.items[1]);
    expect(pick(d, "a", d.items[0]!)).toBeNull();
    expect(pick(deckOf([...d.items, frame("b", 5000)]), "a", frame("b", 5000))).toBe("outside");
  });

  it("moves, resizes and turns what is dragged", () => {
    const orig = d.items[1]!;
    const base = { id: "t", orig, members: [], before: d };
    expect(dragged({ ...base, mode: "move", from: { x: 0, y: 0 } }, { x: 5, y: 7 }, false)[0]).toMatchObject({
      x: 15,
      y: 17,
    });
    expect(dragged({ ...base, mode: "resize", from: { x: 0, y: 0 } }, { x: 50, y: -1000 }, false)[0]).toMatchObject({
      w: 250,
      h: 1,
    });
    expect(dragged({ ...base, mode: "rotate" }, { x: 300, y: 60 }, false)[0]!.rotation).toBe(90);
  });

  it("lists a slide's clicks in order", () => {
    const shown = deckOf([
      frame("a"),
      { ...text("t", 0, 0, "a"), appear: 2 },
      { ...text("u", 0, 0, "a"), appear: 1, disappear: 3 },
    ]);
    const steps = clickSteps(shown.items, shown.items[0]!);
    expect(steps.map((s) => [s.item.id, s.click, s.appears])).toEqual([
      ["u", 1, true],
      ["t", 2, true],
      ["u", 3, false],
    ]);
    expect(clickSteps(shown.items, shown.items[1]!)).toEqual([]);
  });

  it("names untitled slides by their number", () => {
    const frames = [frame("a", 0, { title: "" }), frame("b")];
    expect(titleOf(frames, "a", untitled)).toBe("Slide 1");
    expect(titleOf(frames, "b", untitled)).toBe("b");
  });
});

describe("slide assistant", () => {
  const action = (a: Partial<SlideAssistantAction>): SlideAssistantAction => ({
    type: "add_text",
    slide: 1,
    heading: null,
    bullets: [],
    paragraph: null,
    prompt: null,
    image: null,
    table: [],
    ...a,
  });
  const context = { labels, newSlide: () => frame("new", 1800), untitled };

  it("writes into the layout's placeholder while it says only the placeholder text", () => {
    const ph = { ...text("ph", 100, 100, "a"), text: "Text" };
    const d = deckOf([frame("a"), ph], ["a"]);
    const doc: RichNode = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "New" }] }] };
    const next = putText(d, frame("a"), doc, "Text", false);
    expect(next.items).toHaveLength(2);
    expect(next.items[1]).toMatchObject({ id: "ph", text: "New" });
    expect(putText(deckOf([frame("a")]), frame("a"), doc, "Text", true).items[1]).toMatchObject({
      parent: "a",
      text: "New",
    });
  });

  it("puts a table below what is on the slide", () => {
    const next = putTable(deckOf([frame("a")]), frame("a"), [["a", "b"], ["c"]], "Text");
    expect(next.items[1]).toMatchObject({
      type: "table",
      rows: [
        ["a", "b"],
        ["c", ""],
      ],
      header: true,
      parent: "a",
    });
  });

  it("builds a body from bullets and a paragraph", () => {
    expect(bodyDoc(action({}))).toBeNull();
    expect(bodyDoc(action({ bullets: ["x"], paragraph: "y" }))?.content).toHaveLength(2);
  });

  it("keeps a made slide made", () => {
    const d = deckOf([frame("a", 0, { ai: "made" }), frame("b")]);
    expect(markAi(d, "a", "edited").items[0]).toMatchObject({ ai: "made" });
    expect(markAi(d, "b", "edited").items[1]).toMatchObject({ ai: "edited" });
  });

  it("adds a text to a slide of the path and marks it edited", () => {
    const d = deckOf([frame("a")], ["a"]);
    const r = applyAssistantTo(d, action({ heading: "Hi" }), [], context)!;
    expect(r.shown.id).toBe("a");
    expect(r.deck.items[0]).toMatchObject({ ai: "edited" });
    expect(r.deck.items[1]).toMatchObject({ type: "text", text: "Hi" });
  });

  it("adds a slide after the one named, made by AI", () => {
    const d = deckOf([frame("a"), frame("b", 3600)], ["a", "b"]);
    const r = applyAssistantTo(
      d,
      action({ type: "add_slide", slide: 1, heading: "New one", bullets: ["x"] }),
      [],
      context,
    )!;
    expect(r.deck.path).toEqual(["a", "new", "b"]);
    expect(r.shown).toMatchObject({ id: "new", title: "New one", ai: "made" });
  });

  it("does nothing for a slide that is not there, or a picture not made", () => {
    const d = deckOf([frame("a")], ["a"]);
    expect(applyAssistantTo(d, action({ slide: 2, heading: "x" }), [], context)).toBeNull();
    expect(applyAssistantTo(d, action({ type: "place_image", image: "m" }), [], context)).toBeNull();
    expect(applyAssistantTo(d, action({ type: "propose_image" }), [], context)).toBeNull();
  });

  it("places a made picture beside the text", () => {
    const d = deckOf([frame("a"), text("t", 10, 10, "a")], ["a"]);
    const made = { id: "m", image: "m.png", prompt: "", generator: "" };
    const r = applyAssistantTo(d, action({ type: "place_image", image: "m" }), [made], context)!;
    expect(r.deck.items[2]).toMatchObject({ type: "image", image: "m.png", parent: "a", x: 832 });
  });
});
