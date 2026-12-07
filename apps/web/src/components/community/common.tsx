"use client";

/** What the community's parts share: translating, running an action, the place in the address, icons and dots. */
import { useErrorText } from "@/lib/use-error-text";
import type { CommunityAreaKind } from "@academy/contracts";
import { createContext, type ReactNode, useCallback, useEffect, useState } from "react";

export const KINDS: CommunityAreaKind[] = ["general", "organisation", "class", "creative"];
/** The language this person can translate posts into, when someone (organisation or Premium) pays for it. */
export const TranslateTo = createContext<string | null>(null);
export type Run = <T>(action: () => Promise<T>) => Promise<T | undefined>;

export function useRun(): { run: Run; busy: boolean; error: string | null; setError: (e: string | null) => void } {
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(action: () => Promise<T>) => {
      setBusy(true);
      setError(null);
      try {
        return await action();
      } catch (e) {
        setError(errorText(e));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  ) as Run;
  return { run, busy, error, setError };
}

/** Where the board is: an area, a topic, everything new, or the moderation queue (kept in the address). */
type Place = { area: string | null; topic: string | null; reports: boolean };
export function usePlace(): [Place, (p: Partial<Place>) => void] {
  const read = (): Place => {
    const q = new URLSearchParams(typeof window === "undefined" ? "" : window.location.hash.slice(1));
    return { area: q.get("area"), topic: q.get("topic"), reports: q.has("reports") };
  };
  const [place, setPlace] = useState<Place>({ area: null, topic: null, reports: false });
  useEffect(() => {
    const on = () => setPlace(read());
    on();
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = useCallback((p: Partial<Place>) => {
    const next = { ...read(), ...p };
    const q = new URLSearchParams();
    if (next.area) q.set("area", next.area);
    if (next.topic) q.set("topic", next.topic);
    if (next.reports) q.set("reports", "1");
    window.location.hash = q.toString();
    setPlace(next);
  }, []);
  return [place, go];
}

/** Small outline icons of the board, in the menu's style. */
export const glyph = (d: ReactNode, className = "size-4") => (
  <svg
    viewBox="0 0 24 24"
    className={`shrink-0 ${className}`}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {d}
  </svg>
);
export const ICONS = {
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  latest: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  popular: <path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z" />,
  unanswered: (
    <>
      <path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" />
      <path d="M10 8.5a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2v.5M12 14h.01" />
    </>
  ),
  unread: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    </>
  ),
  all: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  chevron: <path d="M6 15l6-6 6 6" />,
  like: (
    <path d="M7 10v11H4V10zM7 10l4-7a2.5 2.5 0 0 1 3 2.7L13.5 9H19a2 2 0 0 1 2 2.3l-1.2 7.5A2.5 2.5 0 0 1 17.3 21H7" />
  ),
  answers: <path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" />,
  pin: <path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7" />,
  solved: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12l3 3 5-6" />
    </>
  ),
  closed: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  flag: <path d="M5 21V4h11l-2 4 2 4H5" />,
};

/** Each area keeps its colour wherever it shows: a dot in the menu and on its topics. */
const DOTS = [
  "bg-sky-500",
  "bg-emerald-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-teal-500",
  "bg-indigo-500",
  "bg-orange-500",
];
const dotOf = (id: string) => DOTS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % DOTS.length]!;
export const Dot = ({ id, className = "size-2" }: { id: string; className?: string }) => (
  <span className={`inline-block shrink-0 rounded-full ${dotOf(id)} ${className}`} aria-hidden />
);

/** How the topics are listed: newest activity, most talked about, still without an answer, or not read yet. */
