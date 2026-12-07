"use client";

// The canvas deck player's parts (deck-player.tsx): the frame shown and the camera on it, the live presenter's
// place, the speaker notes, and the bar below with its buttons, position and clicks.
import type { CanvasDeck, DeckFrame } from "@academy/contracts";
import { Button } from "@/components/ui";
import { bounds, fit, resolveConnectors, type Camera } from "@/lib/deck";
import type { I18n } from "@/lib/i18n";
import { LivePresenter } from "./presenter";

/** The frame shown: a detour reached by a link, else the path's step; none on the overview. */
export const currentFrame = (frames: DeckFrame[], path: DeckFrame[], detour: string | null, step: number) =>
  detour ? frames.find((f) => f.id === detour) : step >= 0 ? path[step] : undefined;

/** The camera: on the frame shown, else on the whole canvas; nowhere until the player has a size. */
export const cameraOf = (deck: CanvasDeck, current: DeckFrame | undefined, size: { w: number; h: number }): Camera =>
  size.w
    ? current
      ? fit(current, size, current.rotation)
      : fit(bounds(resolveConnectors(deck).items), size, 0, 0.95)
    : { x: 0, y: 0, scale: 0.0001, rotation: 0 };

/** Where the player stands for the presenter: whether there is one, the slide shown, and the step. */
export interface PresenterAt {
  presenterFor: string | undefined;
  pathLength: number;
  current: DeckFrame | undefined;
  detour: string | null;
  step: number;
}

/** The presenter: the slide it speaks for (a frame shown again counts anew), and whether that slide gives it a place. */
export function presenterOf(deck: CanvasDeck, { presenterFor, pathLength, current, detour, step }: PresenterAt) {
  const live = presenterFor && deck.presenter && pathLength ? deck.presenter : null;
  const slideKey = current ? `${detour ? "detour" : step}:${current.id}` : null;
  const avatarSpot = !!current && deck.items.some((i) => i.type === "avatar" && i.parent === current.id);
  return { live, slideKey, avatarSpot };
}

/** The speaker notes of the slide shown, while they are open (presenters only). */
export function notesElement(t: I18n["t"], on: boolean, current: DeckFrame | undefined) {
  return (
    on &&
    current && (
      <div className="max-h-40 overflow-auto border-t border-slate-700 bg-slate-800 p-3 text-sm whitespace-pre-line text-slate-100">
        {current.notes || t("studio.presentations.player.noNotes")}
      </div>
    )
  );
}

/** What the live presenter needs: itself and its presentation, the slide, whether it is the last, and its stream. */
export interface Presenting {
  live: CanvasDeck["presenter"] | null;
  presenterFor: string | undefined;
  slideKey: string | null;
  current: DeckFrame | undefined;
  isLast: boolean;
  setAvatarStream: (stream: MediaStream | null) => void;
  spoken: () => void;
}

/** The live presenter (a talking avatar presenting the deck), where the deck has one. */
export function presenterElement({
  live,
  presenterFor,
  slideKey,
  current,
  isLast,
  setAvatarStream,
  spoken,
}: Presenting) {
  return (
    live &&
    presenterFor && (
      <LivePresenter
        presentationId={presenterFor}
        presenter={live}
        slide={slideKey}
        frame={current?.id ?? null}
        script={current?.script ?? ""}
        isLast={isLast}
        onStream={setAvatarStream}
        onSpoken={spoken}
      />
    )
  );
}

/** What the bar below needs: the position and clicks, notes, and the player's moves. */
export interface Controls {
  step: number;
  total: number;
  click: number;
  clicks: number;
  canNext: boolean;
  presenter: boolean;
  notes: boolean;
  previous: () => void;
  next: () => void;
  go: (to: number, clicks?: number) => void;
  setNotes: (toggle: (on: boolean) => boolean) => void;
  fullscreen: () => void;
}

/** The bar below: back, the position (or the overview), the slide's clicks, on, overview, notes, full screen. */
export function controlsElement(t: I18n["t"], c: Controls) {
  const { step, total, click, clicks, canNext, presenter, notes, previous, next, go, setNotes, fullscreen } = c;
  return (
    <div className="flex flex-wrap items-center gap-2 bg-slate-950 px-3 py-2 text-sm text-slate-200">
      <Button
        variant="ghost"
        className="px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
        onClick={previous}
        disabled={step < 0}
      >
        {t("studio.presentations.player.previous")}
      </Button>
      <span className="tabular-nums" role="status">
        {step < 0
          ? t("studio.presentations.player.overview")
          : t("studio.presentations.player.position", { n: step + 1, total: total })}
      </span>
      {clicks > 0 && (
        <span
          className="flex items-center gap-1"
          aria-label={t("studio.presentations.player.clicks", { n: click, total: clicks })}
        >
          {Array.from({ length: clicks }, (_, i) => (
            <span key={i} className={`size-1.5 rounded-full ${i < click ? "bg-teal-300" : "bg-slate-600"}`} />
          ))}
        </span>
      )}
      <Button
        variant="ghost"
        className="px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
        onClick={next}
        disabled={!canNext}
      >
        {t("studio.presentations.player.next")}
      </Button>
      <span className="flex-1" />
      <Button variant="ghost" className="px-2 py-1 text-xs text-slate-200 hover:bg-slate-800" onClick={() => go(-1)}>
        {t("studio.presentations.player.overview")}
      </Button>
      {presenter && (
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
          onClick={() => setNotes((n) => !n)}
          aria-pressed={notes}
        >
          {t("studio.presentations.player.notes")}
        </Button>
      )}
      <Button variant="ghost" className="px-2 py-1 text-xs text-slate-200 hover:bg-slate-800" onClick={fullscreen}>
        {t("studio.presentations.player.fullscreen")}
      </Button>
    </div>
  );
}
