"use client";

import { useMemo } from "react";
import type { CanvasDeck, DeckFrame, SlideDesign, SlideRole } from "@academy/contracts";
import { layoutItems } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { DeckItems } from "./deck-item";
import { useSize } from "./deck-player";

const W = 1600;
const H = 900;

/** A design's name: the Academy's in the reader's language, an organisation's own as it was named. */
export function useDesignName() {
  const { maybe } = useI18n();
  return (design: SlideDesign) => maybe(`studio.presentations.designs.names.${design.id}`) ?? design.name;
}

/** A sample slide of a design (its title or a content slide), drawn as it would be presented. */
export function DesignPreview({
  design,
  role = "title",
  title,
}: {
  design: SlideDesign;
  role?: SlideRole;
  title: string;
}) {
  const { t } = useI18n();
  const [box, size] = useSize<HTMLDivElement>();
  const deck = useMemo<CanvasDeck>(() => {
    const f: DeckFrame = {
      id: "preview",
      type: "frame",
      x: 0,
      y: 0,
      w: W,
      h: H,
      rotation: 0,
      title,
      notes: "",
      fill: null,
      shape: "rect",
      role,
    };
    const labels = {
      title,
      subtitle: t("studio.presentations.layouts.subtitlePlaceholder"),
      text: t("studio.presentations.layouts.textPlaceholder"),
      caption: t("studio.presentations.layouts.captionPlaceholder"),
      quote: t("studio.presentations.layouts.quotePlaceholder"),
    };
    return {
      version: 1,
      background: "#ffffff",
      design,
      items: [f, ...layoutItems(f, role === "title" ? "title" : "titleContent", labels, design)],
      path: [f.id],
    };
  }, [design, role, title, t]);
  return (
    <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-lg" aria-hidden>
      {size.w > 0 && (
        <div
          className="pointer-events-none absolute top-0 left-0 origin-top-left"
          style={{ transform: `scale(${size.w / W})` }}
        >
          <DeckItems deck={deck} imageBase="" />
        </div>
      )}
    </div>
  );
}
