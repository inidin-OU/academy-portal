"use client";

import { useEffect, useState, type RefObject } from "react";
import { useI18n } from "@/lib/i18n";

/** Whether `el` fills the screen, and a switch for it (the browser's Fullscreen API; Esc leaves it too). */
export function useFullscreen(el: RefObject<HTMLElement | null>): [boolean, (() => void) | null] {
  const [full, setFull] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(Boolean(document.fullscreenEnabled));
    const sync = () => setFull(document.fullscreenElement !== null && document.fullscreenElement === el.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [el]);
  const toggle = () => {
    const done = document.fullscreenElement ? document.exitFullscreen() : el.current?.requestFullscreen();
    done?.catch(() => {});
  };
  return [full, supported ? toggle : null];
}

/**
 * Whether a workspace fills the browser window (over menu and header, without the browser's full
 * screen), and a switch for it. Esc leaves it, unless someone is typing.
 */
export function usePageFill(): [boolean, () => void] {
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (!filled) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (e.key === "Escape" && !typing && !document.fullscreenElement) setFilled(false);
    };
    document.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", esc);
    };
  }, [filled]);
  return [filled, () => setFilled((f) => !f)];
}

/** The two arrows of a workspace: fill the window, and the whole screen (where the browser allows it). */
export function ViewModeButtons({
  filled,
  fullscreen,
  toggleFill,
  toggleFullscreen,
}: {
  filled: boolean;
  fullscreen: boolean;
  toggleFill: () => void;
  toggleFullscreen: (() => void) | null;
}) {
  const { t } = useI18n();
  const button = (label: string, on: boolean, onClick: () => void, path: string) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className="grid size-9 place-items-center rounded-lg bg-white text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50 hover:text-brand-600"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d={path} />
      </svg>
    </button>
  );
  return (
    <>
      {!fullscreen &&
        button(
          t(filled ? "whiteboard.fullscreen.pageExit" : "whiteboard.fullscreen.page"),
          filled,
          toggleFill,
          filled ? "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" : "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
        )}
      {toggleFullscreen &&
        button(
          t(fullscreen ? "whiteboard.fullscreen.exit" : "whiteboard.fullscreen.enter"),
          fullscreen,
          toggleFullscreen,
          fullscreen ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
        )}
    </>
  );
}
