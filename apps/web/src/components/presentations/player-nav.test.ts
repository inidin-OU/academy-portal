import { describe, expect, it } from "vitest";
import type { CanvasDeck } from "@academy/contracts";
import { deckEdges, deckOpening, opensAtEnd } from "./player-nav";

// Where a deck opens and where its edges are, for the lesson room's arrows (lib/slide-nav).

const path = [{ id: "a" }, { id: "b" }, { id: "c" }];
/** The last slide "c" has two clicks: one item appears on the first, another on the second. */
const deck = {
  items: [
    { id: "x", parent: "c", appear: 1 },
    { id: "y", parent: "c", appear: 2 },
    { id: "z", parent: "a", appear: 1 },
  ],
} as unknown as CanvasDeck;

describe("deckOpening", () => {
  it("opens forwards on the first slide with no click done", () => {
    expect(deckOpening(deck, path, undefined, false)).toEqual({ step: 0, click: 0, atEnd: false });
  });

  it("opens backwards on the last slide as it ended, all its clicks done", () => {
    expect(deckOpening(deck, path, undefined, true)).toEqual({ step: 2, click: 2, atEnd: true });
  });

  it("lets a slide asked for (from a question) win over coming back", () => {
    expect(deckOpening(deck, path, 1, true)).toEqual({ step: 1, click: 0, atEnd: false });
    expect(opensAtEnd(1, true)).toBe(false);
  });

  it("shows the overview of a deck without a path", () => {
    expect(deckOpening(deck, [], undefined, true)).toEqual({ step: -1, click: 0, atEnd: false });
  });
});

describe("deckEdges", () => {
  it("has nothing before the first slide with no click done", () => {
    expect(deckEdges(0, 3, 0, 1)).toEqual({ canPrev: false, canNext: true });
  });

  it("can go back from a click on the first slide", () => {
    expect(deckEdges(0, 3, 1, 1).canPrev).toBe(true);
  });

  it("goes on through the last slide's clicks, then has nothing after it", () => {
    expect(deckEdges(2, 3, 1, 2)).toEqual({ canPrev: true, canNext: true });
    expect(deckEdges(2, 3, 2, 2)).toEqual({ canPrev: true, canNext: false });
  });

  it("goes on from the overview to the first slide, never back", () => {
    expect(deckEdges(-1, 3, 0, 0)).toEqual({ canPrev: false, canNext: true });
  });
});
