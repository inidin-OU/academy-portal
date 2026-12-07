/** The AI mark in the corner of a picture, sound or film a model made. */
import type { CSSProperties } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * The mark of a picture, sound or film a model made (ADR 0317): in its corner, wherever the slide is
 * shown, to learners too. It appears and leaves with its item.
 */
export function AiMark({
  item,
  style,
}: {
  item: { x: number; y: number; w: number; h: number };
  style: CSSProperties;
}) {
  const { t } = useI18n();
  // Sized to the item, never smaller than can be read on a slide.
  const size = Math.max(Math.min(item.w, item.h) * 0.07, 14);
  return (
    <span
      data-testid="ai-file"
      className="pointer-events-none absolute flex items-center rounded-full border border-slate-300 bg-white/95 font-semibold whitespace-nowrap text-slate-700"
      style={{
        left: item.x + size * 0.4,
        top: item.y + size * 0.4,
        fontSize: size,
        padding: `${size * 0.2}px ${size * 0.6}px`,
        opacity: style.opacity,
        transition: style.transition,
      }}
    >
      {t("common.aiGeneratedPlain")}
    </span>
  );
}
