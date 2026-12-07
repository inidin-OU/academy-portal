"use client";

import type { ReactNode } from "react";
import { Button, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * Long lists as one line per entry: above them search, filters, how many there are
 * and the button that adds one (opening a dialog); each line shows the entry's name, a line of
 * what matters (state, role, a date) and opens the details on a click.
 */

/** What lies above a list: search, filters, the count and the add button. */
export function ListToolbar({
  search,
  onSearch,
  searchLabel,
  filters,
  count,
  shown,
  actions,
}: {
  search?: string;
  onSearch?: (q: string) => void;
  /** The search box's label (and placeholder); "Search" when left out. */
  searchLabel?: string;
  /** Selects or chips that narrow the list. */
  filters?: ReactNode;
  /** How many entries there are in all… */
  count?: number;
  /** …and how many the search and filters leave. */
  shown?: number;
  /** The add button, or a menu. */
  actions?: ReactNode;
}) {
  const { t, number } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {onSearch && (
        <Input
          type="search"
          value={search ?? ""}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={searchLabel ?? t("common.search")}
          aria-label={searchLabel ?? t("common.search")}
          className="!w-full sm:!w-64"
        />
      )}
      {filters}
      {count !== undefined && (
        <span className="text-xs text-slate-500" aria-live="polite">
          {shown !== undefined && shown !== count
            ? t("common.layout.shown", { shown: number(shown), count: number(count) })
            : t("common.items", { count })}
        </span>
      )}
      {actions && <span className="ml-auto flex flex-wrap items-center gap-2">{actions}</span>}
    </div>
  );
}

/** The frame around the lines; `empty` shows when there are none. */
export function SummaryList({
  children,
  empty,
  testId,
  label,
}: {
  children: ReactNode;
  empty?: ReactNode;
  testId?: string;
  label?: string;
}) {
  const items = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  if (items.length === 0)
    return empty ? (
      <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-500 dark:border-slate-800">
        {empty}
      </p>
    ) : null;
  return (
    <ul
      data-testid={testId}
      aria-label={label}
      className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/40"
    >
      {children}
    </ul>
  );
}

/**
 * One entry: name, a line of what matters, badges on the right. With `onOpen` the whole line is a
 * button that opens the details (a dialog); `actions` are buttons of their own beside it.
 */
export function SummaryRow({
  title,
  meta,
  aside,
  leading,
  actions,
  onOpen,
  openLabel,
  selected,
  testId,
}: {
  title: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  /** A picture or icon in front. */
  leading?: ReactNode;
  actions?: ReactNode;
  onOpen?: () => void;
  /** What a screen reader says for the open button, when the title alone doesn't say it. */
  openLabel?: string;
  selected?: boolean;
  testId?: string;
}) {
  const body = (
    <>
      {leading && <span className="shrink-0">{leading}</span>}
      <span className="min-w-[min(12rem,60%)] flex-1">
        <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">{title}</span>
        {meta && <span className="mt-0.5 block text-xs text-slate-500">{meta}</span>}
      </span>
      {aside && <span className="flex flex-wrap items-center gap-1 sm:justify-end">{aside}</span>}
    </>
  );
  return (
    <li
      data-testid={testId}
      className={`flex flex-wrap items-center gap-x-2 ${selected ? "bg-brand-50/60 dark:bg-brand-700/20" : ""}`}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          className="flex min-w-0 flex-[1_1_16rem] flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-500 dark:hover:bg-slate-900/50"
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-[1_1_16rem] flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">{body}</div>
      )}
      {actions && <span className="flex shrink-0 items-center gap-1 px-2 pb-2 sm:pb-0 sm:pl-0">{actions}</span>}
    </li>
  );
}

/** Whether an entry matches a search: every word of it in one of the texts, ignoring case and accents. */
export function matches(query: string, ...texts: (string | null | undefined)[]) {
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold(texts.filter(Boolean).join(" "));
  return words.every((w) => hay.includes(w));
}

/**
 * Below a long list: "Show more" while entries are left, so the page shows the first part and grows
 * on request instead of a waterfall. Hidden when all are shown.
 */
export function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  const { t } = useI18n();
  if (shown >= total) return null;
  return (
    <div className="flex justify-center">
      <Button type="button" variant="secondary" onClick={onMore}>
        {t("common.layout.showMore", { count: total - shown })}
      </Button>
    </div>
  );
}
