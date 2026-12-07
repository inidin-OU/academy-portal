"use client";

// The lesson room's previous / next arrows. In a presentation they page through its slides first and switch to the
// neighbouring lesson only at the first or last slide; back from the following lesson, the presentation opens on its
// last slide. The slide state stays in the player, which hands over a SlideNav (lib/slide-nav).

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ButtonGroup, RoundButton } from "@/components/live-room/shell";
import { useI18n } from "@/lib/i18n";
import {
  arrowAction,
  enterAtEnd,
  enterAtStart,
  enteredAtEnd,
  type ArrowAction,
  type ArrowDirection,
  type SlideNav,
} from "@/lib/slide-nav";

/** A neighbouring lesson on the learner's way. */
type Neighbour = { id: string; title: string } | undefined;

/** What the room hands the presentation player, so the arrows and the player's own bar share one slide state. */
export type PlayerLink = {
  onNav: (nav: SlideNav | null) => void;
  onEdge: (dir: ArrowDirection) => void;
  atEnd: boolean;
};

/**
 * The arrows of lesson `loId` between `prev` and `next`; `open` shows another lesson. Returns the arrows and the
 * link for a presentation player (the room passes it to PresentationView; other lessons ignore it).
 */
export function useLessonArrows({
  loId,
  prev,
  next,
  open,
}: {
  loId: string;
  prev: Neighbour;
  next: Neighbour;
  open: (id: string) => void;
}): { arrows: ReactNode; player: PlayerLink } {
  const { t } = useI18n();
  const [reported, setReported] = useState<{ id: string; nav: SlideNav | null }>({ id: "", nav: null });
  const nav = reported.id === loId ? reported.nav : null;
  // Read once per lesson, then forgotten: only the step right after "back" opens a presentation at its end.
  const atEnd = useMemo(() => enteredAtEnd(loId), [loId]);
  useEffect(() => enterAtStart(), [loId]);

  const onNav = useCallback((n: SlideNav | null) => setReported({ id: loId, nav: n }), [loId]);
  const go = useCallback(
    (dir: ArrowDirection) => {
      const to = dir === "next" ? next : prev;
      if (!to) return;
      if (dir === "prev") enterAtEnd(to.id);
      else enterAtStart();
      open(to.id);
    },
    [next, prev, open],
  );
  const press = (dir: ArrowDirection, action: ArrowAction) => {
    if (action === "slide") (dir === "next" ? nav?.next : nav?.prev)?.();
    else if (action === "lesson") go(dir);
  };

  const back = arrowAction("prev", nav, !!prev);
  const on = arrowAction("next", nav, !!next);
  const backLabel =
    back === "slide"
      ? t("learn.room.previousSlide")
      : prev
        ? t("learn.room.previousTitle", { title: prev.title })
        : t("learn.previous");
  const onLabel =
    on === "slide"
      ? t("learn.room.nextSlide")
      : next
        ? t("learn.room.nextTitle", { title: next.title })
        : t("learn.room.nextLesson");

  const arrows = (
    <ButtonGroup label={t("learn.room.navigation")}>
      <RoundButton icon="back" label={backLabel} disabled={back === "none"} onClick={() => press("prev", back)} />
      <RoundButton icon="forward" label={onLabel} disabled={on === "none"} onClick={() => press("next", on)} />
    </ButtonGroup>
  );
  return { arrows, player: { onNav, onEdge: go, atEnd } };
}
