"use client";

// The canvas deck player: presents a deck along its path with clicks, links, full screen and a live presenter.

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from "react";
import { isNarration, type CanvasDeck, type DeckItem, type DeckVideo } from "@academy/contracts";
import { clicksOf, framesOf, shownAt, worldTransform } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { leaveAtEdge, type ArrowDirection, type SlideNav } from "@/lib/slide-nav";
import { DeckItems, DeckVideos, type ItemState } from "./deck-item";
import { deckEdges, deckOpening, useEndOnce, usePlayerNav } from "./player-nav";
import { AvatarLive, FloatingAvatar } from "./presenter";
import {
  cameraOf,
  controlsElement,
  currentFrame,
  notesElement,
  presenterElement,
  presenterOf,
} from "./deck-player-parts";

/** Watches an element's size. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/**
 * Presents a canvas deck: the camera flies (zoom, pan, rotation) from frame to frame along the
 * path. Arrow keys, space, click or swipe go on: first through the clicks of a slide (what appears and
 * disappears on it), then to the next slide. Escape shows the whole canvas; F is full screen;
 * S shows the speaker notes (`presenter` only: trainers, never learners). `onEnd` runs when the last frame is reached;
 * `onSlide` follows the step shown. With `presenterFor` (the presentation's id) and a presenter in the
 * deck, a talking avatar can present it live (not in live sessions, where everyone follows one person).
 * In a lesson, `onNav` hands the lesson room this one slide state for its arrows, `onEdge` lets the keyboard go on
 * to the neighbouring lesson at the first or last slide, and `atEnd` opens on the last slide (coming back).
 */
export function DeckPlayer({
  deck,
  imageBase,
  onEnd,
  start,
  onSlide,
  follow: followStep,
  presenter = false,
  className = "",
  videos,
  presenterFor,
  onNav,
  onEdge,
  atEnd,
}: {
  deck: CanvasDeck;
  imageBase: string;
  /** The presentation's id, for its presenter (the talking avatar) to present it live. */
  presenterFor?: string;
  /** The Studio recordings on its slides (from the presentation). */
  videos?: Record<string, DeckVideo>;
  onEnd?: () => void;
  /** Step of the path to open at (from 0). */
  start?: number;
  /** The step shown now (from 0), or null on the overview. */
  onSlide?: (step: number | null) => void;
  /** Step someone else is on (from 0, e.g. the presenter in a live session): shown whenever it changes. */
  follow?: number;
  presenter?: boolean;
  className?: string;
  /** The slide state for the lesson room's arrows (null once the player goes). */
  onNav?: (nav: SlideNav | null) => void;
  /** The keyboard went past the first or last slide (not while the player itself is full screen). */
  onEdge?: (dir: ArrowDirection) => void;
  /** Open on the last slide as it ended (the learner came back from the next lesson); `start` wins. */
  atEnd?: boolean;
}) {
  const { t } = useI18n();
  const [box, size] = useSize<HTMLDivElement>();
  const shell = useRef<HTMLDivElement>(null);
  const frames = framesOf(deck);
  const path = deck.path.map((id) => frames.find((f) => f.id === id)).filter((f) => f !== undefined);
  const [opening] = useState(() => deckOpening(deck, path, start, atEnd));
  /** -1: overview of the whole canvas. */
  const [step, setStep] = useState(opening.step);
  /** Clicks done on the slide shown. */
  const [click, setClick] = useState(opening.click);
  const [notes, setNotes] = useState(false);
  const [animate, setAnimate] = useState(false);
  /** A frame reached through a link that is not the current step of the path. */
  const [detour, setDetour] = useState<string | null>(null);
  const touch = useRef<number | null>(null);
  /** The presenter's live picture and sound, while it presents. */
  const [avatarStream, setAvatarStream] = useState<MediaStream | null>(null);
  const advancing = useRef<ReturnType<typeof setTimeout> | null>(null);

  const go = useCallback(
    (to: number, clicks = 0) => {
      if (advancing.current) clearTimeout(advancing.current);
      advancing.current = null;
      setAnimate(true);
      setDetour(null);
      setClick(clicks);
      setStep(Math.max(-1, Math.min(path.length - 1, to)));
    },
    [path.length],
  );
  useEffect(() => {
    if (followStep !== undefined) go(followStep);
  }, [followStep, go]);

  useEffect(() => {
    onSlide?.(step >= 0 ? step : null);
  }, [step, onSlide]);

  useEndOnce(step, 0, path.length - 1, onEnd, opening.atEnd);

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void shell.current?.requestFullscreen?.();
  }, []);

  const current = currentFrame(frames, path, detour, step);
  /** Someone following a live presenter sees each slide whole: the presenter's clicks do not travel. */
  const ownClicks = followStep === undefined || onSlide !== undefined;
  const clicks = current && ownClicks ? clicksOf(deck, current.id) : 0;
  /** On: the slide's next click, or the next slide once all are done. Back: the click before, or the previous slide as it ended. */
  const next = () => (current && click < clicks ? setClick(click + 1) : go(step + 1));
  const previous = () =>
    click > 0 ? setClick(click - 1) : go(step - 1, step > 0 && ownClicks ? clicksOf(deck, path[step - 1]!.id) : 0);

  const edges = deckEdges(step, path.length, click, clicks);
  usePlayerNav(edges, previous, next, onNav);

  /** Arrow keys page like the lesson room's arrows: past the first or last slide on to the neighbouring lesson. */
  const onKey = (e: KeyboardEvent) => {
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) {
      if (edges.canNext || !leaveAtEdge(onEdge, "next", shell.current)) next();
    } else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) {
      if (edges.canPrev || !leaveAtEdge(onEdge, "prev", shell.current)) previous();
    } else if (e.key === "Escape" || e.key === "o") go(-1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(path.length - 1);
    else if (e.key === "f") fullscreen();
    else if (e.key === "s" && presenter) setNotes((n) => !n);
    else return;
    e.preventDefault();
  };

  /** A linked frame: its first stop on the path, or a detour to it when it is not on the path. */
  const follow = (frameId: string) => {
    const at = path.findIndex((f) => f.id === frameId);
    if (at >= 0) go(at);
    else {
      setAnimate(true);
      setClick(0);
      setDetour(frameId);
    }
  };

  /**
   * How each item stands: on the slide shown as its clicks say (its sounds and films run); on slides
   * already shown as they ended; elsewhere as they begin. The overview shows every slide as it ends.
   */
  const visited = new Set(path.slice(0, Math.max(0, step)).map((f) => f.id));
  const stateOf = (item: DeckItem): ItemState => {
    if (!item.parent) return {};
    if (current?.id === item.parent) {
      const clicks = ownClicks ? click : clicksOf(deck, item.parent);
      const shown = shownAt(item, clicks);
      // The read-aloud sounds (from the course factory) keep quiet while the presenter speaks, or when the deck mutes them.
      const narration = isNarration(item) && (avatarStream !== null || Boolean(deck.narrationMuted));
      return { hidden: !shown, playing: shown && item.type === "media" && !narration, clicks };
    }
    const clicks = !current || visited.has(item.parent) ? clicksOf(deck, item.parent) : 0;
    return { hidden: !shownAt(item, clicks), clicks };
  };
  const camera = cameraOf(deck, current, size);

  /** The presenter: the slide it speaks for (a frame shown again counts anew), and whether that slide gives it a place. */
  const { live, slideKey, avatarSpot } = presenterOf(deck, {
    presenterFor,
    pathLength: path.length,
    current,
    detour,
    step,
  });
  /** The script was said: the slide's remaining clicks show, then the next slide follows. */
  const spoken = () => {
    if (current && click < clicks) {
      setClick(clicks);
      advancing.current = setTimeout(() => go(step + 1), 1500);
    } else go(step + 1);
  };
  useEffect(() => () => void (advancing.current && clearTimeout(advancing.current)), []);

  const swipe = (e: TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (start === null) return;
    const dx = e.changedTouches[0]!.clientX - start;
    if (Math.abs(dx) > 40) (dx < 0 ? next : previous)();
  };

  return (
    <div ref={shell} className={`flex flex-col bg-slate-900 ${className}`}>
      <div
        ref={box}
        tabIndex={0}
        role="region"
        aria-roledescription={t("studio.presentations.player.label")}
        aria-label={current?.title || t("studio.presentations.player.overview")}
        onKeyDown={onKey}
        onClick={(e) => {
          // Using a film's or sound's own controls does not move on.
          if ((e.target as Element).closest("[data-media]")) return;
          const link = (e.target as Element).closest<HTMLElement | SVGElement>("[data-link]")?.dataset.link;
          if (link) follow(link);
          else next();
        }}
        onTouchStart={(e) => (touch.current = e.touches[0]!.clientX)}
        onTouchEnd={swipe}
        className="relative min-h-0 flex-1 cursor-pointer overflow-hidden outline-none"
        style={{ background: deck.background }}
      >
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            transform: worldTransform(camera, size),
            transition: animate ? "transform 1s cubic-bezier(0.65, 0, 0.35, 1)" : "none",
          }}
        >
          <DeckVideos videos={videos}>
            <AvatarLive.Provider value={{ stream: avatarStream, preview: null }}>
              <DeckItems deck={deck} imageBase={imageBase} stateOf={stateOf} />
            </AvatarLive.Provider>
          </DeckVideos>
        </div>
        {avatarStream && !avatarSpot && <FloatingAvatar stream={avatarStream} />}
      </div>
      {notesElement(t, presenter && notes, current)}
      <div className="h-1 bg-slate-700" aria-hidden>
        <div
          className="h-full bg-teal-400 transition-[width]"
          style={{ width: `${path.length ? ((step + 1) / path.length) * 100 : 0}%` }}
        />
      </div>
      {presenterElement({
        live,
        presenterFor,
        slideKey,
        current,
        isLast: !detour && step === path.length - 1,
        setAvatarStream,
        spoken,
      })}
      {controlsElement(t, {
        step,
        total: path.length,
        click,
        clicks,
        canNext: edges.canNext,
        presenter,
        notes,
        previous,
        next,
        go,
        setNotes,
        fullscreen,
      })}
    </div>
  );
}
