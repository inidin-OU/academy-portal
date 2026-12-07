"use client";

// What the deck player and the PDF viewer share for the lesson room's one navigation (see lib/slide-nav): where a
// deck opens, where its edges are, reporting the slide state as a SlideNav, and counting the end only once.

import { useEffect, useRef } from "react";
import type { CanvasDeck } from "@academy/contracts";
import { clicksOf } from "@/lib/deck";
import { endCounts, openingStep, type SlideNav } from "@/lib/slide-nav";

/** Whether a player opens on its last slide: coming back from the next lesson, unless a slide was asked for. */
export function opensAtEnd(start: number | undefined, atEnd: boolean | undefined): boolean {
  return !!atEnd && start === undefined;
}

/** Where a deck opens: the step, and the clicks done on it (all of them when opened at the end, as the slide ended). */
export function deckOpening(
  deck: CanvasDeck,
  path: readonly { id: string }[],
  start: number | undefined,
  atEnd: boolean | undefined,
): { step: number; click: number; atEnd: boolean } {
  const fromEnd = opensAtEnd(start, atEnd) && path.length > 0;
  const step = openingStep(path.length, start, fromEnd);
  return { step, click: fromEnd ? clicksOf(deck, path[step]?.id ?? "") : 0, atEnd: fromEnd };
}

/** Whether a deck can page back or on from `step` with `click` of the slide's `clicks` done (the overview is -1). */
export function deckEdges(step: number, count: number, click: number, clicks: number) {
  return { canPrev: step > 0 || click > 0, canNext: step < count - 1 || click < clicks };
}

/**
 * Reports the player's slide state to the lesson room whenever an edge changes, and null when the player goes. The
 * handle always pages the player's current state (the room never keeps a second one).
 */
export function usePlayerNav(
  edges: { canPrev: boolean; canNext: boolean },
  prev: () => void,
  next: () => void,
  onNav: ((nav: SlideNav | null) => void) | undefined,
) {
  const latest = useRef({ prev, next });
  useEffect(() => {
    latest.current = { prev, next };
  });
  const { canPrev, canNext } = edges;
  useEffect(() => {
    onNav?.({ canPrev, canNext, prev: () => latest.current.prev(), next: () => latest.current.next() });
  }, [canPrev, canNext, onNav]);
  useEffect(() => () => onNav?.(null), [onNav]);
}

/**
 * Runs `onEnd` once when the `last` step (-1 while unknown) is shown. Opened on it from the next lesson
 * (`openedAtEnd`), it waits until the learner left it and came back: arriving backwards does not count as seen.
 */
export function useEndOnce(
  step: number,
  first: number,
  last: number,
  onEnd: (() => void) | undefined,
  openedAtEnd: boolean,
) {
  const ended = useRef(false);
  const moved = useRef(false);
  useEffect(() => {
    if (last < first) return;
    if (step !== last) moved.current = true;
    else if (!ended.current && (last === first || endCounts(openedAtEnd, moved.current))) {
      ended.current = true;
      onEnd?.();
    }
  }, [step, first, last, onEnd, openedAtEnd]);
}
