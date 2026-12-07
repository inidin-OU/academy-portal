/** A layout's placeholder on a slide, shown only in the editor. */
import type { CSSProperties } from "react";
import type { DeckItem } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { corner } from "./common";

/** A layout's placeholder: a dashed box saying what goes in; only while editing. */
export function SlotView({ item, style }: { item: Extract<DeckItem, { type: "slot" }>; style: CSSProperties }) {
  const { t } = useI18n();
  const size = Math.min(item.w, item.h);
  return (
    <div
      className="absolute grid place-items-center border-dashed border-sky-400 bg-sky-50/70 text-sky-700"
      style={{ ...style, borderWidth: Math.max(2, size * 0.008), borderRadius: corner(item, 0.04) }}
    >
      <div
        className="flex flex-col items-center text-center"
        style={{ gap: size * 0.04, fontSize: Math.max(10, size * 0.06) }}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ width: size * 0.22, height: size * 0.22 }}
          aria-hidden
        >
          {item.accept === "image" ? (
            <path d="M4 5h16v14H4zM4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18M15.5 9.5h.01" />
          ) : (
            <path d="M4 6h11v12H4zM15 10l5-3v10l-5-3" />
          )}
        </svg>
        <span className="font-medium">
          {t(item.accept === "image" ? "studio.presentations.slot.image" : "studio.presentations.slot.media")}
        </span>
      </div>
    </div>
  );
}
