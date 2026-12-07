"use client";

import { useEffect, useState } from "react";
import type { MyReadAloudView } from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { SPOKEN_MAX, spokenText } from "@/lib/spoken-text";

/** Asked once per session: whether the assistants' answers can be read aloud to me. */
const views = new Map<string, Promise<MyReadAloudView | null>>();

export function useReadAloud(): MyReadAloudView | null {
  const { session } = useAuth();
  const token = session?.token;
  const [view, setView] = useState<MyReadAloudView | null>(null);
  useEffect(() => {
    if (!token) return;
    let live = true;
    let asked = views.get(token);
    if (!asked) {
      asked = api.myReadAloud(token).catch(() => null);
      views.set(token, asked);
    }
    void asked.then((v) => live && setView(v));
    return () => {
      live = false;
    };
  }, [token]);
  return view;
}

/** What plays now, on the whole page: a new reading stops the one before. */
let playing: { id: number; audio: HTMLAudioElement; url: string; stop: () => void } | null = null;
let runs = 0;

function stopPlaying() {
  if (!playing) return;
  playing.audio.pause();
  URL.revokeObjectURL(playing.url);
  const stop = playing.stop;
  playing = null;
  stop();
}

/**
 * A speaker beside something the AI wrote (ADR 0197): reads it aloud in my voice, a second tap
 * stops. Only one reading plays at a time on the page. Nothing shows where no voice reads to me.
 */
export function ReadAloudButton({
  text,
  className,
  language,
}: {
  text: string;
  className?: string;
  /** The text's language when it isn't the reader's (ADR 0204). */ language?: string;
}) {
  const { t } = useI18n();
  const { session } = useAuth();
  const view = useReadAloud();
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);

  // Stops the voice when the text goes.
  useEffect(() => () => void (playing?.id === run && stopPlaying()), [run]);

  if (!view?.available || !session || !text.trim()) return null;
  const token = session.token;

  async function toggle() {
    if (state !== "idle") {
      if (state === "loading") runs++;
      if (playing?.id === run) stopPlaying();
      setState("idle");
      return;
    }
    stopPlaying();
    setError(null);
    const id = ++runs;
    setRun(id);
    setState("loading");
    try {
      const blob = await api.readAloud(token, spokenText(text) || text.trim().slice(0, SPOKEN_MAX), language);
      // Stopped while loading, or another reading started meanwhile.
      if (runs !== id) return setState("idle");
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      playing = { id, audio, url, stop: () => setState("idle") };
      audio.onended = () => playing?.id === id && stopPlaying();
      audio.onerror = () => {
        if (playing?.id === id) stopPlaying();
        setError(t("voice.readFailed"));
      };
      setState("playing");
      await audio.play();
    } catch (err) {
      if (playing?.id === id) stopPlaying();
      setState("idle");
      setError(err instanceof ApiRequestError && err.status === 429 ? t("voice.errors.limit") : t("voice.readFailed"));
    }
  }

  const label = state === "idle" ? t("voice.readAloud") : t("voice.stopReading");
  return (
    <span className={`inline-flex items-center gap-1 align-middle ${className ?? ""}`}>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={label}
        title={label}
        aria-pressed={state !== "idle"}
        aria-busy={state === "loading"}
        data-testid="read-aloud"
        className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-sm ${
          state === "idle"
            ? "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            : "bg-brand-50 text-brand-700 dark:bg-brand-700/30 dark:text-brand-100"
        }`}
      >
        {state === "loading" ? (
          <span
            aria-hidden
            className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        ) : (
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {state === "playing" ? (
              <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" />
            ) : (
              <>
                <path d="M4 10v4h4l5 4V6L8 10H4Z" />
                <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
              </>
            )}
          </svg>
        )}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-700 dark:text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
