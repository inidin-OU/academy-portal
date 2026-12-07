"use client";

// Shows a presentation by its id: loads it and hands it to the PDF viewer or the canvas deck player.

import { useEffect, useState } from "react";
import type { Presentation } from "@academy/contracts";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import type { ArrowDirection, SlideNav } from "@/lib/slide-nav";
import { useErrorText } from "@/lib/use-error-text";
import { DeckPlayer } from "./deck-player";
import { PdfViewer } from "./pdf-viewer";

/**
 * Loads a presentation and shows it: a PDF page by page, or a canvas deck along its path. Slides count from 0. In a
 * lesson, `onNav`, `onEdge` and `atEnd` join it to the lesson room's arrows (see lib/slide-nav).
 */
export function PresentationView({
  presentationId,
  onEnd,
  start,
  onSlide,
  className = "h-[70vh] min-h-80",
  onNav,
  onEdge,
  atEnd,
}: {
  presentationId: string;
  onEnd?: () => void;
  start?: number;
  onSlide?: (slide: number | null) => void;
  className?: string;
  onNav?: (nav: SlideNav | null) => void;
  onEdge?: (dir: ArrowDirection) => void;
  atEnd?: boolean;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.presentation(session.token, presentationId).then(
      (r) => setPresentation(r.presentation),
      (e) => setError(errorText(e)),
    );
  }, [session, presentationId, errorText]);

  if (error) return <ErrorText error={error} />;
  if (!presentation) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (presentation.kind === "pdf") {
    return presentation.fileUrl ? (
      <PdfViewer
        fileUrl={presentation.fileUrl}
        onEnd={onEnd}
        start={start}
        onSlide={onSlide}
        onNav={onNav}
        onEdge={onEdge}
        atEnd={atEnd}
        className={`overflow-hidden rounded-xl ${className}`}
      />
    ) : (
      <p className="text-sm text-slate-500">{t("studio.presentations.noFile")}</p>
    );
  }
  return presentation.deck ? (
    <DeckPlayer
      deck={presentation.deck}
      imageBase={presentation.imageBase}
      videos={presentation.videos}
      presenterFor={presentation.id}
      onEnd={onEnd}
      start={start}
      onSlide={onSlide}
      onNav={onNav}
      onEdge={onEdge}
      atEnd={atEnd}
      presenter={can(session?.user, "teach")}
      className={`overflow-hidden rounded-xl ${className}`}
    />
  ) : null;
}
