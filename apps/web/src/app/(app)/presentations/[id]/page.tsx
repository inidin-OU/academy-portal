"use client";

import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Presentation } from "@academy/contracts";
import { DeckEditor } from "@/components/presentations/deck-editor";
import { PdfViewer } from "@/components/presentations/pdf-viewer";
import { PresentationVideoDialog } from "@/components/presentations/presentation-video";
import { Button, ErrorText, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { pdfPages } from "@/lib/pdf";
import { useErrorText } from "@/lib/use-error-text";

/** Edits a presentation: the canvas editor, or (PDF) its title and file. */
export default function PresentationEditorPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  /** Said before a PDF is chosen: a model made it (ADR 0362). */
  const [aiPdf, setAiPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** The presentation as last saved, for a video of it (the editor saves a moment after each change). */
  const [video, setVideo] = useState<Presentation | null>(null);
  // After a PowerPoint import: what it could not take over (from the address, once).
  const [skipped, setSkipped] = useState<{ items: number; pictures: number } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const items = Number(q.get("skipped") ?? 0) || 0;
    const pictures = Number(q.get("pictures") ?? 0) || 0;
    if (items || pictures) setSkipped({ items, pictures });
  }, []);

  useEffect(() => {
    if (!session) return;
    api.presentation(session.token, id).then(
      (r) => {
        setPresentation(r.presentation);
        setTitle(r.presentation.title);
      },
      (e) => setError(errorText(e)),
    );
  }, [session, id, errorText]);

  async function rename() {
    if (!session || !presentation || !title.trim() || title.trim() === presentation.title) return;
    try {
      setPresentation((await api.updatePresentation(session.token, id, { title: title.trim() })).presentation);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function replacePdf(file: File | undefined) {
    if (!session || !file) return;
    setError(null);
    try {
      setBusy(t("studio.presentations.reading"));
      const pages = await pdfPages(file);
      setBusy(t("studio.uploading", { percent: 0 }));
      await api.uploadPresentationFile(
        session.token,
        id,
        file,
        (f) => setBusy(t("studio.uploading", { percent: Math.round(f * 100) })),
        aiPdf,
      );
      setPresentation((await api.updatePresentation(session.token, id, { pages })).presentation);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function openVideo() {
    if (!session) return;
    try {
      setVideo((await api.presentation(session.token, id)).presentation);
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!presentation)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  // A canvas deck takes all the room the page has; its editor has its own full-screen switch.
  return (
    <div className={presentation.kind === "canvas" ? "flex min-h-0 flex-1 flex-col gap-3" : "space-y-4"}>
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/presentations" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
          {t("studio.presentations.back")}
        </Link>
        <Input
          aria-label={t("studio.renameLabel")}
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void rename()}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="max-w-md text-base font-semibold"
        />
        {presentation.usedIn.length > 0 && (
          <span className="text-xs text-slate-500">
            {t("studio.presentations.usedIn", { count: presentation.usedIn.length })}
          </span>
        )}
        <span className="flex-1" />
        <Button
          variant="secondary"
          className="px-3 py-1.5 text-xs"
          disabled={presentation.kind === "pdf" && !presentation.hasFile}
          onClick={() => void openVideo()}
        >
          {t("studio.presentations.video.open")}
        </Button>
      </div>
      <ErrorText error={error} />
      {skipped && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span className="flex-1">
            {[
              skipped.items ? t("studio.presentations.import.skippedItems", { count: skipped.items }) : "",
              skipped.pictures ? t("studio.presentations.import.skippedPictures", { count: skipped.pictures }) : "",
            ]
              .filter(Boolean)
              .join(" ")}
          </span>
          <button
            type="button"
            className="text-amber-700 hover:text-amber-900"
            aria-label={t("common.close")}
            onClick={() => setSkipped(null)}
          >
            ×
          </button>
        </div>
      )}

      {presentation.kind === "canvas" && presentation.deck ? (
        <DeckEditor
          presentationId={presentation.id}
          initial={presentation.deck}
          imageBase={presentation.imageBase}
          videos={presentation.videos}
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <AiFileBadge ai={presentation.aiGenerated} />
            <AiUploadCheck checked={aiPdf} onChange={setAiPdf} disabled={busy !== null} />
            <input
              ref={fileInput}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                void replacePdf(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button variant="secondary" disabled={busy !== null} onClick={() => fileInput.current?.click()}>
              {busy ??
                (presentation.hasFile ? t("studio.presentations.replacePdf") : t("studio.presentations.uploadPdf"))}
            </Button>
            <span className="text-xs text-slate-500">{t("studio.presentations.pdfHint")}</span>
          </div>
          {presentation.fileUrl ? (
            <PdfViewer
              key={presentation.updatedAt}
              fileUrl={presentation.fileUrl}
              className="h-[70vh] min-h-80 overflow-hidden rounded-xl"
            />
          ) : (
            <p className="text-sm text-slate-500">{t("studio.presentations.noFile")}</p>
          )}
        </div>
      )}
      {video && <PresentationVideoDialog presentation={video} onClose={() => setVideo(null)} />}
    </div>
  );
}
