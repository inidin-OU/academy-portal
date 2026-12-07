"use client";

// PresentationVideoDialog's slide pictures: drawing and uploading a picture of each slide (a PDF's pages here, a
// canvas deck's frames out of sight in the dialog), handed to the providers as scene backgrounds.
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { DeckFrame, Presentation } from "@academy/contracts";
import { api, apiUrl } from "@/lib/api";
import type { useAuth } from "@/lib/auth";
import type { I18n } from "@/lib/i18n";
import { openPdf } from "@/lib/pdf";
import { DeckStills, pdfPicture, type Slide } from "./common";

/** What drawing the pictures works with: the person, the presentation and its slides, and the drawing state. */
export interface Drawing {
  session: ReturnType<typeof useAuth>["session"];
  presentation: Presentation;
  t: I18n["t"];
  slides: Slide[];
  pictures: RefObject<string[]>;
  drawn: RefObject<{ resolve: () => void; reject: (e: unknown) => void } | null>;
  drawing: DeckFrame[] | null;
  setBusy: Dispatch<SetStateAction<string | null>>;
  setDrawing: Dispatch<SetStateAction<DeckFrame[] | null>>;
}

/** Draws and uploads a picture of every slide (or the first `count`); their names in order. */
export async function takePicturesOf(count: number, d: Drawing): Promise<string[]> {
  const { session, presentation, t, slides, pictures, drawn, setBusy, setDrawing } = d;
  if (!session) return [];
  pictures.current = [];
  const upload = async (n: number, picture: Blob) => {
    setBusy(t("studio.presentations.video.drawing", { n: n + 1, total: count }));
    pictures.current[n] = (await api.uploadPresentationImage(session.token, presentation.id, picture)).image;
  };
  if (presentation.kind === "pdf") {
    if (!presentation.fileUrl) throw new Error(t("studio.presentations.noFile"));
    const doc = await openPdf({ url: apiUrl(presentation.fileUrl) });
    try {
      for (let n = 0; n < count; n++) await upload(n, await pdfPicture(presentation.fileUrl, slides[n]!.page!, doc));
    } finally {
      void doc.loadingTask.destroy();
    }
    return pictures.current;
  }
  const frames = slides.slice(0, count).map((s) => s.frame!);
  await new Promise<void>((resolve, reject) => {
    drawn.current = { resolve, reject };
    setDrawing(frames);
  });
  setDrawing(null);
  return pictures.current;
}

/** The slides being drawn out of sight, each handed over as a picture. */
export function stillsElement({ session, presentation, t, pictures, drawn, drawing, setBusy }: Drawing) {
  return (
    drawing &&
    presentation.deck && (
      <DeckStills
        deck={presentation.deck}
        imageBase={presentation.imageBase}
        frames={drawing}
        onPicture={async (n, picture) => {
          await (async () => {
            if (!session) return;
            setBusy(t("studio.presentations.video.drawing", { n: n + 1, total: drawing.length }));
            pictures.current[n] = (await api.uploadPresentationImage(session.token, presentation.id, picture)).image;
          })();
          if (n === drawing.length - 1) drawn.current?.resolve();
        }}
        onError={(err) => drawn.current?.reject(err)}
      />
    )
  );
}
