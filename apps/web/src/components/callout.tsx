"use client";
/**
 * A callout box in a lesson text (ADR 0592): its kind's symbol and title, then its text, in the course design's
 * colours (note in the primary colour, tip in the accent, important in the heading colour, warning and caution in
 * amber and red). The kind is never told by colour alone: the title names it.
 */
import type { ReactNode } from "react";
import { calloutKinds, type CalloutKind } from "@/lib/markdown-callouts";
import { useI18n } from "@/lib/i18n";

// The box takes the cards' soft shade and its words the text and heading colours, which every design keeps
// readable on its cards; only the stripe and the symbol carry the kind's colour.
const LOOK: Record<CalloutKind, { stripe: string; symbol: string; mark: string }> = {
  note: { stripe: "border-brand-500", mark: "text-brand-600", symbol: "ℹ" },
  tip: { stripe: "border-teal-500", mark: "text-teal-600", symbol: "✦" },
  important: { stripe: "border-course-heading", mark: "text-course-heading", symbol: "★" },
  warning: { stripe: "border-amber-500", mark: "text-amber-600", symbol: "⚠" },
  caution: { stripe: "border-course-danger", mark: "text-course-danger-text", symbol: "⛔" },
};

/** The callout of `kind` (one of calloutKinds; anything else shows as a note). */
export function Callout({ kind, children }: { kind: unknown; children?: ReactNode }) {
  const { t } = useI18n();
  const k: CalloutKind = (calloutKinds as readonly unknown[]).includes(kind) ? (kind as CalloutKind) : "note";
  const look = LOOK[k];
  return (
    <aside className={`my-4 rounded-r-lg border-l-4 bg-course-soft px-4 py-3 text-course-text ${look.stripe}`}>
      <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-course-heading">
        <span aria-hidden className={look.mark}>
          {look.symbol}
        </span>
        {t(`courseDesign.callout.${k}`)}
      </p>
      <div className="[&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
    </aside>
  );
}
