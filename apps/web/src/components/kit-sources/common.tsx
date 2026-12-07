"use client";

/** The date format and source address helpers that the source register and its catalogue both show. */

import type { FormatAt } from "@/lib/i18n";

/** A day with two-digit day and month and the full year, in the reader's format; "–" when there is none. */
export const day = (f: FormatAt, iso: string | null) =>
  iso ? f(iso, { day: "2-digit", month: "2-digit", year: "numeric" }) : "–";

/** A source address split into host (without "www.") and path, for showing; the whole text when it is no URL. */
export function hostPath(url: string) {
  try {
    const u = new URL(url);
    return { host: u.hostname.replace(/^www\./, ""), path: `${u.pathname}${u.search}`.replace(/\/$/, "") };
  } catch {
    return { host: url, path: "" };
  }
}

/** A source address as a link: host in front, path below. */
export function SourceLink({ url }: { url: string }) {
  const { host, path } = hostPath(url);
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="block min-w-0 hover:underline">
      <span className="font-medium text-brand-700 dark:text-brand-300">{host}</span>
      {path && <span className="block truncate text-xs text-slate-500">{path}</span>}
    </a>
  );
}
