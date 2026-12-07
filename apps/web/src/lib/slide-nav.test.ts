import { describe, expect, it, vi } from "vitest";
import {
  arrowAction,
  endCounts,
  enterAtEnd,
  enterAtStart,
  enteredAtEnd,
  leaveAtEdge,
  openingStep,
  ownFullscreen,
  type SlideNav,
} from "./slide-nav";

// The lesson room's arrows in a presentation: slides first, the neighbouring lesson only at the edges.

const nav = (canPrev: boolean, canNext: boolean): SlideNav => ({ canPrev, canNext, prev: () => {}, next: () => {} });

describe("arrowAction", () => {
  it("pages through the slides in the middle of a presentation", () => {
    expect(arrowAction("next", nav(true, true), true)).toBe("slide");
    expect(arrowAction("prev", nav(true, true), true)).toBe("slide");
  });

  it("goes to the next lesson on the last slide, and to the previous one on the first", () => {
    expect(arrowAction("next", nav(true, false), true)).toBe("lesson");
    expect(arrowAction("prev", nav(false, true), true)).toBe("lesson");
  });

  it("does nothing at an edge without a lesson that way", () => {
    expect(arrowAction("next", nav(true, false), false)).toBe("none");
    expect(arrowAction("prev", nav(false, true), false)).toBe("none");
  });

  it("still pages on the last lesson's slides", () => {
    expect(arrowAction("next", nav(false, true), false)).toBe("slide");
  });

  it("switches lessons as before when the lesson is no presentation", () => {
    expect(arrowAction("next", null, true)).toBe("lesson");
    expect(arrowAction("prev", null, true)).toBe("lesson");
    expect(arrowAction("prev", null, false)).toBe("none");
  });
});

describe("openingStep", () => {
  it("opens on the first slide when arriving forwards", () => {
    expect(openingStep(3, undefined, false)).toBe(0);
  });

  it("opens on the last slide when coming back from the next lesson", () => {
    expect(openingStep(3, undefined, true)).toBe(2);
  });

  it("lets an asked slide win and keeps it in range", () => {
    expect(openingStep(3, 1, true)).toBe(1);
    expect(openingStep(3, 9, false)).toBe(2);
    expect(openingStep(3, -4, false)).toBe(0);
  });

  it("shows the overview of an empty deck", () => {
    expect(openingStep(0, undefined, true)).toBe(-1);
  });
});

describe("endCounts", () => {
  it("counts the last slide reached by paging", () => {
    expect(endCounts(false, false)).toBe(true);
  });

  it("does not count arriving backwards on it, only coming back to it", () => {
    expect(endCounts(true, false)).toBe(false);
    expect(endCounts(true, true)).toBe(true);
  });
});

describe("entering a lesson", () => {
  it("remembers only the lesson entered backwards, until the next lesson is entered", () => {
    enterAtEnd("b");
    expect(enteredAtEnd("b")).toBe(true);
    expect(enteredAtEnd("c")).toBe(false);
    enterAtStart();
    expect(enteredAtEnd("b")).toBe(false);
  });
});

describe("leaving at an edge", () => {
  const el = (inside: Element | null = null) => ({ contains: (o: Element | null) => o === inside }) as Element;

  it("counts only the player's own full screen, not the whole room's", () => {
    const full = {} as Element;
    expect(ownFullscreen(el(full), full)).toBe(true);
    expect(ownFullscreen(el(), full)).toBe(false);
    expect(ownFullscreen(el(), null)).toBe(false);
  });

  it("hands over to the lesson room when there is one", () => {
    const onEdge = vi.fn();
    expect(leaveAtEdge(onEdge, "next", el())).toBe(true);
    expect(onEdge).toHaveBeenCalledWith("next");
    expect(leaveAtEdge(undefined, "prev", el())).toBe(false);
  });
});
