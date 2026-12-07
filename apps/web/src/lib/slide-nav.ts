// One navigation for a presentation lesson: the lesson room's arrows page through the slides first and switch to
// the neighbouring lesson only at the edges. The slide state stays in the player (deck or PDF); it hands the room a
// SlideNav whenever that state changes, and the room only decides what an arrow does with it.

/** What a player reports about where it stands, and how to page: the one slide state, seen from outside. */
export type SlideNav = {
  /** A slide (or a click on it) before the one shown. */
  canPrev: boolean;
  /** A slide (or a click on it) after the one shown. */
  canNext: boolean;
  prev: () => void;
  next: () => void;
};

/** Which way an arrow points. */
export type ArrowDirection = "prev" | "next";

/** What an arrow does: page within the presentation, switch to the neighbouring lesson, or nothing. */
export type ArrowAction = "slide" | "lesson" | "none";

/**
 * What the lesson room's arrow in `dir` does: with a presentation that still has slides that way it pages,
 * otherwise it switches lessons if there is a lesson that way.
 */
export function arrowAction(dir: ArrowDirection, nav: SlideNav | null, hasLesson: boolean): ArrowAction {
  const canPage = dir === "next" ? nav?.canNext : nav?.canPrev;
  if (canPage) return "slide";
  return hasLesson ? "lesson" : "none";
}

/** The step a player opens at: the asked one, or the last when the learner came back from the next lesson. */
export function openingStep(count: number, start: number | undefined, atEnd: boolean): number {
  if (count <= 0) return -1;
  if (start !== undefined) return Math.max(0, Math.min(count - 1, start));
  return atEnd ? count - 1 : 0;
}

/**
 * Whether reaching the last step counts as the end of the presentation (for progress). Opening on it because the
 * learner came back from the next lesson does not count; once they page there again it does.
 */
export function endCounts(openedAtEnd: boolean, movedSinceOpening: boolean): boolean {
  return !openedAtEnd || movedSinceOpening;
}

/** The lesson the learner is entering backwards (from the following lesson), until the room has read it. */
let enteringAtEnd: string | null = null;

/** Notes that the lesson `id` is entered backwards, so its presentation opens on its last slide. */
export function enterAtEnd(id: string): void {
  enteringAtEnd = id;
}

/** Notes a lesson entered forwards or from elsewhere: no presentation opens at its end. */
export function enterAtStart(): void {
  enteringAtEnd = null;
}

/** Whether the lesson `id` was entered backwards (stays readable until the next enter call). */
export function enteredAtEnd(id: string): boolean {
  return enteringAtEnd === id;
}

/**
 * Whether the player `shell` itself (or a part of it) is shown full screen: leaving the lesson would close that view
 * abruptly, so the keyboard stays on the last or first slide there. The whole lesson room full screen does not count.
 */
export function ownFullscreen(shell: Element | null, full: Element | null): boolean {
  return !!shell && !!full && shell.contains(full);
}

/**
 * The keyboard reached an edge of the presentation: hands over to the neighbouring lesson and says so, unless there is
 * no lesson room to hand over to or the player itself is full screen (then the player's own keys stay as they were).
 */
export function leaveAtEdge(
  onEdge: ((dir: ArrowDirection) => void) | undefined,
  dir: ArrowDirection,
  shell: Element | null,
): boolean {
  if (!onEdge || ownFullscreen(shell, typeof document === "undefined" ? null : document.fullscreenElement))
    return false;
  onEdge(dir);
  return true;
}
