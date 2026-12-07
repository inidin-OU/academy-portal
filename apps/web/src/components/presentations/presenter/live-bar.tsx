"use client";

/**
 * The live presenter's bar under the player: start, the speech status, questions, time left and end.
 * Markup only: the session, its state and its timers stay with LivePresenter, which passes them in.
 */

import type { FormEvent, RefObject } from "react";
import type { PresenterState } from "@academy/contracts";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { clock, PresenterAvailability } from "@/components/presentations/presenter-availability";
import type { Phase, Speech } from "./common";

const BAR = "flex flex-wrap items-center gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200";
const SMALL = "px-2 py-1 text-xs";

/** What the bar shows and what its controls call, all owned by LivePresenter. */
export interface LiveBarProps {
  /** The element that plays the presenter's sound. */
  audio: RefObject<HTMLVideoElement | null>;
  state: PresenterState | null;
  phase: Phase;
  speech: Speech;
  /** Whether the deck's presenter takes questions. */
  questions: boolean;
  talking: boolean;
  typed: string;
  caption: string;
  error: string | null;
  /** Seconds left in the session. */
  left: number;
  onStart: () => Promise<void>;
  onTalk: (on: boolean) => Promise<void>;
  onAsk: (e: FormEvent) => void;
  onTyped: (text: string) => void;
  onGoOn: () => void;
  onFinish: () => Promise<void>;
}

/** The bar's markup for each phase: a start button while idle, a note while connecting, the controls while live. */
export function LiveBar({
  audio,
  state,
  phase,
  speech,
  questions,
  talking,
  typed,
  caption,
  error,
  left,
  onStart,
  onTalk,
  onAsk,
  onTyped,
  onGoOn,
  onFinish,
}: LiveBarProps) {
  const { t } = useI18n();
  return (
    <div className={BAR}>
      {/* The sound, and the picture the slides show. */}
      <video
        ref={audio}
        autoPlay
        playsInline
        className="pointer-events-none fixed top-0 left-0 size-px opacity-0"
        aria-hidden
      />
      <span className="rounded-full bg-violet-500/20 px-2 py-0.5 font-semibold text-violet-200">
        {t("studio.presentations.presenter.mark")}
      </span>
      {phase === "idle" ? (
        <>
          <Button
            className={SMALL}
            onClick={() => void onStart()}
            disabled={!state?.available || state.maxSessionSeconds < 30}
          >
            {t("studio.presentations.presenter.start")}
          </Button>
          <PresenterAvailability state={state} />
          <span className="w-full text-[11px] text-slate-500">{t("studio.presentations.presenter.disclosure")}</span>
        </>
      ) : phase === "connecting" ? (
        <span>{t("studio.presentations.presenter.connecting")}</span>
      ) : (
        <>
          <span className="text-slate-300" role="status">
            {t(`studio.presentations.presenter.speech.${speech}`)}
          </span>
          {questions && (
            <>
              <Button
                variant={talking ? "primary" : "secondary"}
                className={SMALL}
                onPointerDown={() => void onTalk(true)}
                onPointerUp={() => void onTalk(false)}
                onPointerLeave={() => talking && void onTalk(false)}
                onKeyDown={(e) => e.key === " " && !e.repeat && void onTalk(true)}
                onKeyUp={(e) => e.key === " " && void onTalk(false)}
              >
                {talking
                  ? t("studio.presentations.presenter.listening")
                  : t("studio.presentations.presenter.holdToAsk")}
              </Button>
              <form onSubmit={onAsk} className="flex min-w-[12rem] flex-1 gap-1.5">
                <input
                  value={typed}
                  onChange={(e) => onTyped(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder={t("studio.presentations.presenter.typeQuestion")}
                  aria-label={t("studio.presentations.presenter.typeQuestion")}
                  className="min-w-0 flex-1 rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <Button type="submit" variant="secondary" className={SMALL} disabled={!typed.trim()}>
                  {t("studio.presentations.presenter.send")}
                </Button>
              </form>
            </>
          )}
          {speech === "asking" && (
            <Button variant="secondary" className={SMALL} onClick={onGoOn}>
              {t("studio.presentations.presenter.goOn")}
            </Button>
          )}
          <span className="tabular-nums text-slate-400">
            {t("studio.presentations.presenter.left", { time: clock(left) })}
          </span>
          <Button
            variant="ghost"
            className={`${SMALL} text-red-300 hover:bg-slate-800`}
            onClick={() => void onFinish()}
          >
            {t("studio.presentations.presenter.end")}
          </Button>
          {caption && (
            <p className="w-full truncate text-slate-300" aria-live="polite">
              {caption}
            </p>
          )}
        </>
      )}
      {error && (
        <p className="w-full text-red-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
