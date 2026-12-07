"use client";

/** The headset button that starts and stops the conversation mode, with the ring that follows the voice level. */
import type { RefObject } from "react";
import { useI18n } from "@/lib/i18n";
import type { Phase } from "./common";

/** Starts the mode when it is off, stops it when it runs; while listening, a ring grows with the voice. */
export function ConversationButton({
  buttonRef,
  on,
  busy,
  phase,
  level,
  onToggle,
}: {
  /** The button, for the notice before the first conversation to come back to. */
  buttonRef: RefObject<HTMLButtonElement | null>;
  on: boolean;
  busy: boolean;
  phase: Phase;
  /** The microphone's level, 0 to 1. */
  level: number;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onToggle}
      disabled={!on && busy}
      aria-pressed={on}
      aria-label={on ? t("voice.conversation.stop") : t("voice.conversation.start")}
      title={on ? t("voice.conversation.stop") : t("voice.conversation.start")}
      data-testid="conversation-mode"
      className={`relative inline-flex size-10 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${
        on
          ? "border-brand-600 bg-brand-600 text-white"
          : "border-slate-300 bg-white text-slate-600 hover:border-brand-500 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
      }`}
    >
      {phase === "listening" && (
        <span
          aria-hidden
          className="absolute inset-0 rounded-full bg-brand-400/40 transition-transform duration-100"
          style={{ transform: `scale(${1 + level * 0.45})` }}
        />
      )}
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="relative size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* A headset: speaking and listening. */}
        <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
        <rect x="3" y="14" width="4" height="6" rx="1.5" />
        <rect x="17" y="14" width="4" height="6" rx="1.5" />
      </svg>
    </button>
  );
}
