"use client";

// The Studio's presentations: create one from a template, upload a PDF, import PowerPoint, present, delete.
import { AiUploadCheck } from "@/components/ai-upload";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PresentationSummary, SlideDesignChoices } from "@academy/contracts";
import { useDesignName } from "@/components/presentations/design-preview";
import { PresentationView } from "@/components/presentations/presentation-view";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { templateDeck, type Template } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { pdfPages } from "@/lib/pdf";
import { pptxToDeck } from "@/lib/pptx";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { PresentationCards } from "./presentation-cards";
import { SlideDesigns } from "./slide-designs";
import { designsElement, importError, templatesElement } from "./presentation-parts";
import { FormDialog } from "@/components/form-dialog";

const SMALL = "px-2 py-1 text-xs";

/** The organisation's presentations: create one from a template, upload a PDF, open, present, delete. */
export function Presentations() {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [items, setItems] = useState<PresentationSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<Template>("mindmap");
  const [title, setTitle] = useState("");
  const [choices, setChoices] = useState<SlideDesignChoices | null>(null);
  /** The design of the new presentation: an id from the choices, or "none". */
  const [design, setDesign] = useState("none");
  const designName = useDesignName();
  const [presenting, setPresenting] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Said before a PDF is chosen: a model made it (ADR 0362). */
  const [aiPdf, setAiPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const pdfInput = useRef<HTMLInputElement>(null);
  const pptxInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!session) return;
    api.presentations(session.token).then(
      (r) => setItems(r.presentations),
      (e) => setError(errorText(e)),
    );
  }, [session, tick, errorText]);

  useEffect(() => {
    if (!session) return;
    api.slideDesigns(session.token).then(
      (c) => {
        setChoices(c);
        setDesign(c.current);
      },
      (e) => setError(errorText(e)),
    );
  }, [session, errorText]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setError(null);
    try {
      const deck = templateDeck(
        template,
        {
          topic: title.trim(),
          branch: (n) => t("studio.presentations.create.branch", { n }),
          slide: (n) => t("studio.presentations.path.untitled", { n }),
          layout: {
            title: title.trim(),
            subtitle: t("studio.presentations.layouts.subtitlePlaceholder"),
            text: t("studio.presentations.layouts.textPlaceholder"),
            caption: t("studio.presentations.layouts.captionPlaceholder"),
            quote: t("studio.presentations.layouts.quotePlaceholder"),
          },
        },
        choices?.designs.find((d) => d.id === design),
      );
      const { presentation } = await api.createPresentation(session.token, {
        kind: "canvas",
        title: title.trim(),
        deck,
      });
      router.push(`/presentations/${presentation.id}`);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function uploadPdf(file: File | undefined) {
    if (!session || !file) return;
    setError(null);
    try {
      setBusy(t("studio.presentations.reading"));
      const pages = await pdfPages(file);
      const { presentation } = await api.createPresentation(session.token, {
        kind: "pdf",
        title: file.name.replace(/\.pdf$/i, "").slice(0, 200) || "PDF",
      });
      await api.uploadPresentationFile(
        session.token,
        presentation.id,
        file,
        (f) => setBusy(t("studio.uploading", { percent: Math.round(f * 100) })),
        aiPdf,
      );
      await api.updatePresentation(session.token, presentation.id, { pages });
      setTick((n) => n + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  /** Turns a PowerPoint file into an editable canvas presentation and opens it in the editor. */
  async function importPptx(file: File | undefined) {
    if (!session || !file) return;
    setError(null);
    if (!/\.pptx$/i.test(file.name)) {
      setError(t("studio.presentations.import.notPptx"));
      return;
    }
    let created: string | null = null;
    let skipped = { items: 0, pictures: 0 };
    try {
      setBusy(t("studio.presentations.import.reading"));
      const { presentation } = await api.createPresentation(session.token, {
        kind: "canvas",
        title: file.name.replace(/\.pptx$/i, "").slice(0, 200) || "PowerPoint",
      });
      created = presentation.id;
      const title = file.name.replace(/\.pptx$/i, "");
      const deck = await pptxToDeck(
        file,
        async (image) => (await api.uploadPresentationImage(session.token, presentation.id, image)).image,
        ({ slide, total }) => setBusy(t("studio.presentations.import.progress", { slide, total })),
        // Small sounds stay files of the deck; films (and large sounds) go into the Studio, only to be shown.
        async (media, kind) => {
          setBusy(t("studio.presentations.import.media", { name: media.name }));
          if (kind === "audio" && media.size <= 50 * 1024 * 1024) {
            const stored = await api.uploadPresentationMedia(session.token, presentation.id, media);
            return { file: stored.file };
          }
          const { video, uploadUrl } = await api.createVideo(session.token, {
            filename: media.name,
            contentType: media.type,
            sizeBytes: media.size,
            language: locale,
            title: `${title} – ${media.name}`.slice(0, 200),
            transcribe: false,
          });
          await api.uploadVideoSource(session.token, uploadUrl, media, (f) =>
            setBusy(t("studio.presentations.import.mediaProgress", { name: media.name, percent: Math.round(f * 100) })),
          );
          return { asset: video.id };
        },
        (s) => (skipped = s),
      );
      await api.updatePresentation(session.token, presentation.id, { deck });
      // The editor says what could not be taken over.
      const left = skipped.items || skipped.pictures ? `?skipped=${skipped.items}&pictures=${skipped.pictures}` : "";
      router.push(`/presentations/${presentation.id}${left}`);
    } catch (err) {
      if (created) void api.deletePresentation(session.token, created).catch(() => {});
      setError(importError(t, err, errorText));
    } finally {
      setBusy(null);
    }
  }

  async function remove(p: PresentationSummary) {
    if (!session || !(await askConfirm(t("studio.deleteConfirm", { title: p.title })))) return;
    try {
      await api.deletePresentation(session.token, p.id);
      setTick((n) => n + 1);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setCreating(true)}>{t("studio.presentations.new")}</Button>
        <input
          ref={pdfInput}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            void uploadPdf(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button variant="secondary" disabled={busy !== null} onClick={() => pdfInput.current?.click()}>
          {busy ?? t("studio.presentations.uploadPdf")}
        </Button>
        <AiUploadCheck checked={aiPdf} onChange={setAiPdf} disabled={busy !== null} />
        <input
          ref={pptxInput}
          type="file"
          accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          className="hidden"
          onChange={(e) => {
            void importPptx(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button
          variant="secondary"
          disabled={busy !== null}
          onClick={() => pptxInput.current?.click()}
          title={t("studio.presentations.import.hint")}
        >
          {t("studio.presentations.import.button")}
        </Button>
        <span className="text-xs text-slate-500">{t("studio.presentations.pdfHint")}</span>
      </div>

      {/* A new presentation is set up in a window. */}
      <FormDialog
        open={creating}
        onClose={() => setCreating(false)}
        size="xl"
        title={t("studio.presentations.new")}
        dirty={!!title.trim()}
        error={creating ? error : null}
      >
        <form onSubmit={create} className="space-y-4">
          <Field label={t("studio.presentations.create.name")}>
            <Input required autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          {templatesElement(t, template, setTemplate)}
          {template !== "mindmap" && choices && designsElement(t, { choices, design, setDesign, title, designName })}
          <div className="flex gap-2">
            <Button type="submit" disabled={!title.trim()}>
              {t("studio.presentations.create.submit")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      </FormDialog>
      <ErrorText error={error} />

      {presenting && (
        <div className="space-y-2">
          <Button variant="secondary" className={SMALL} onClick={() => setPresenting(null)}>
            {t("studio.presentations.editor.stopPresenting")}
          </Button>
          <PresentationView presentationId={presenting} />
        </div>
      )}

      <PresentationCards items={items} onPresent={setPresenting} onRemove={(p) => void remove(p)} />
      {choices && <SlideDesigns choices={choices} onChange={(c) => (setChoices(c), setDesign(c.current))} />}
    </div>
  );
}
