"use client";

import { API_URL } from "@/lib/api-base";
import { ProxiedImage } from "./signed-in-media";

/** Fallback colours when a course has no cover image, taken in turn: navy, turquoise, warm yellow. */
const fallbacks = [
  { band: "bg-gradient-to-br from-brand-600 to-brand-500", disc: "bg-teal-500 text-white" },
  { band: "bg-gradient-to-br from-teal-50 to-teal-100", disc: "bg-teal-500 text-white" },
  { band: "bg-gradient-to-br from-amber-50 to-amber-100", disc: "bg-amber-400 text-brand-600" },
];

export const BookIcon = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
    <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
  </svg>
);

/** Absolute address of a cover or media path the API returned. */
export const mediaSrc = (path: string) => `${API_URL}${path}`;

/**
 * A course's cover image, or a coloured band with a book when it has none (or while it loads).
 * Covers need signing in (ADR 0337): fetched with the session, shown from a `blob:` address.
 */
export function CourseCover({
  coverUrl,
  index = 0,
  className = "h-32",
}: {
  coverUrl: string | null;
  index?: number;
  className?: string;
}) {
  const c = fallbacks[index % fallbacks.length]!;
  const band = (
    <div aria-hidden className={`grid place-items-center ${c.band} ${className}`}>
      <span className={`grid size-14 place-items-center rounded-full shadow-sm ${c.disc}`}>
        <BookIcon className="size-7" />
      </span>
    </div>
  );
  if (coverUrl)
    return (
      <ProxiedImage src={mediaSrc(coverUrl)} className={`w-full object-cover ${className}`} fallback={band} lazy />
    );
  return band;
}
