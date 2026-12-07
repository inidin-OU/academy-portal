"use client";

/** What the diagram panels share: colours, the card frame, attachments, a chip and a section, full screen. */

import { createContext, useCallback, useEffect, useState, type ReactNode, type RefObject } from "react";
import { type DiagramContent, type DiagramFile, type DiagramLinkKind } from "@academy/contracts";
import { type IconName } from "../look";

export const PRIO_STYLE = [
  "",
  "border-brand-200 text-brand-500",
  "border-amber-300 text-amber-700",
  "border-red-300 text-red-700",
];
export const DONE = { fill: "#e7f5ee", stroke: "#86c9a5", text: "#14532d" };
/** The info card's frame: a floating panel on smaller screens, the right column on wide ones. */
export const CARD =
  "rounded-xl border border-slate-200 bg-white text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 xl:rounded-none xl:border-0 xl:border-l xl:shadow-none";

/** Files and linked content of the diagram, kept by the page (it talks to the server). */
export interface Attachments {
  linked: Map<string, DiagramContent>;
  files: Map<string, DiagramFile>;
  /** The content one can link, once asked for. */
  content: DiagramContent[] | null;
  loadContent: () => void;
  remember: (c: DiagramContent) => void;
  /** `ai`: its uploader says a model made the file (ADR 0317). */
  upload: (file: File, ai?: boolean) => Promise<DiagramFile | null>;
  removeFile: (id: string) => Promise<void>;
  download: (file: DiagramFile) => void;
}
export const Attach = createContext<Attachments | null>(null);
export const linkKey = (l: { kind: DiagramLinkKind; id: string }) => `${l.kind}:${l.id}`;
export const KIND_ICON: Record<DiagramLinkKind, IconName> = {
  course: "book",
  video: "video",
  whiteboard: "board",
  presentation: "slides",
};
export const HREF: Record<DiagramLinkKind, (id: string) => string> = {
  course: (id) => `/author/${id}`,
  video: (id) => `/studio/recordings/${id}`,
  whiteboard: (id) => `/whiteboard/${id}`,
  presentation: (id) => `/presentations/${id}`,
};

export const Chip = ({ className = "", children }: { className?: string; children: ReactNode }) => (
  <span
    className={`inline-flex items-center gap-0.5 rounded-full border bg-white px-1.5 text-[10.5px] leading-4 font-semibold whitespace-nowrap ${className}`}
  >
    {children}
  </span>
);

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2 border-b border-slate-200 px-4 py-3 last:border-b-0 dark:border-slate-700">
    <h3 className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{title}</h3>
    {children}
  </section>
);

/**
 * Presenting: the element fills the screen (where the browser allows it, else it just turns read-only)
 * until set off again or the person leaves full screen with Esc.
 */
export function useFullscreen(ref: RefObject<HTMLElement | null>): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => {
      if (!document.fullscreenElement) setOn(false);
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const set = useCallback(
    (next: boolean) => {
      setOn(next);
      if (next) ref.current?.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    },
    [ref],
  );
  return [on, set];
}
