"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * A part that opens on a click: its title and one line of what is in it (state, a key value), the
 * content below. Pages show their parts folded so a person reads the overview first and opens
 * what they check (ADR 0226: no waterfall pages).
 *
 * - `id`: the part can be opened by a link; it opens when the address's hash names it
 *   (`#payments/stripe` opens the part `stripe` on the tab `payments`), and the page scrolls to it.
 * - `lazy`: the content is only built once the part is opened (forms that load data, say).
 * - `tone`: "danger" for parts that remove or end something.
 */
export type FoldTone = "default" | "danger" | "muted";

const Chevron = () => (
  <svg aria-hidden viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform">
    <path
      fill="currentColor"
      d="M7.2 4.7a.75.75 0 0 1 1.06 0l4.77 4.77a.75.75 0 0 1 0 1.06l-4.77 4.77a.75.75 0 1 1-1.06-1.06L11.44 10 7.2 5.76a.75.75 0 0 1 0-1.06Z"
    />
  </svg>
);

const TONE: Record<FoldTone, string> = {
  default: "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/40",
  danger: "border-red-200 bg-white dark:border-red-900/60 dark:bg-slate-950/40",
  muted: "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40",
};

/**
 * Whether the address's hash names this part: any part after the page's tab (`#payments/stripe`,
 * or `#ai/providers/openai` under tabs of a tab). The first part is always the page's tab.
 */
export const hashNames = (hash: string, id: string) => hash.replace(/^#/, "").split("/").slice(1).includes(id);

export function Fold({
  title,
  meta,
  aside,
  open,
  defaultOpen,
  onToggle,
  id,
  lazy,
  tone = "default",
  count,
  children,
  testId,
}: {
  title: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  /** Kept open or shut by the caller. */
  open?: boolean;
  /** Open at first, then up to the person. */
  defaultOpen?: boolean;
  onToggle?: (open: boolean) => void;
  id?: string;
  lazy?: boolean;
  tone?: FoldTone;
  /** A number beside the title (entries inside, say). */
  count?: number;
  children: ReactNode;
  testId?: string;
}) {
  const [isOpen, setOpen] = useState(open ?? defaultOpen ?? false);
  const [seen, setSeen] = useState(isOpen);
  useEffect(() => {
    if (open !== undefined) setOpen(open);
  }, [open]);
  useEffect(() => {
    if (!id) return;
    const read = () => {
      if (!hashNames(window.location.hash, id)) return;
      setOpen(true);
      setSeen(true);
      document.getElementById(id)?.scrollIntoView({ block: "start" });
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [id]);
  const shown = isOpen || seen;
  return (
    // Only this part's own arrow turns: nested parts keep theirs until they open.
    <details
      id={id}
      open={isOpen}
      data-testid={testId}
      onToggle={(e) => {
        const now = (e.currentTarget as HTMLDetailsElement).open;
        if (now === isOpen) return;
        setOpen(now);
        if (now) setSeen(true);
        onToggle?.(now);
      }}
      className={`scroll-mt-20 rounded-lg border [&[open]>summary>svg]:rotate-90 ${TONE[tone]}`}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-start gap-x-2 gap-y-1 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-900/50 [&::-webkit-details-marker]:hidden">
        <Chevron />
        <span className="min-w-[min(14rem,80%)] flex-1">
          <span
            className={`block text-sm font-semibold ${tone === "danger" ? "text-red-800 dark:text-red-300" : "text-slate-900 dark:text-slate-100"}`}
          >
            {title}
            {count !== undefined && (
              <span className="ml-2 rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {count}
              </span>
            )}
          </span>
          {meta && <span className="mt-0.5 block text-xs text-slate-500">{meta}</span>}
        </span>
        {aside && <span className="ml-6 flex flex-wrap items-center gap-1 sm:ml-0 sm:justify-end">{aside}</span>}
      </summary>
      <div className="space-y-4 border-t border-slate-200 px-3 py-3 dark:border-slate-800">
        {lazy && !shown ? null : children}
      </div>
    </details>
  );
}

/** Several folded parts one under the other, with a small gap. */
export function Folds({ children }: { children: ReactNode }) {
  return <div className="space-y-2">{children}</div>;
}
