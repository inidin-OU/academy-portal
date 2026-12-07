"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MAX_TRANSLATION_DOCUMENT_BYTES,
  translatableDocuments,
  type Formality,
  type TranslationDocumentView,
} from "@academy/contracts";
import { defaultTarget, TargetPicker, useTranslationLanguages } from "@/components/translation";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { pdfPages } from "@/lib/pdf";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

const SMALL = "px-2.5 py-1 text-xs";
const ACCEPT = Object.keys(translatableDocuments)
  .map((ext) => `.${ext}`)
  .join(",");

/** Saves a Blob under a file name, the way a download link would. */
function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Studio → Translate → Documents: whole files translated by DeepL with their layout. */
export function DocumentTranslator() {
  const { session } = useAuth();
  const { t, locale, dateTime, number } = useI18n();
  const errorText = useErrorText();
  const languages = useTranslationLanguages();
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState("");
  const [formality, setFormality] = useState<Formality>("default");
  const [docs, setDocs] = useState<TranslationDocumentView[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (languages && languages !== "off" && !target) setTarget(defaultTarget(languages, locale));
  }, [languages, locale, target]);

  const load = useCallback(() => {
    if (session)
      api.translationDocuments(session.token).then(
        (r) => setDocs(r.documents),
        () => {},
      );
  }, [session]);
  useEffect(load, [load]);

  // Documents being translated are asked about every few seconds; that also fetches finished ones.
  const pendingKey = docs
    .filter((d) => d.status === "translating")
    .map((d) => d.id)
    .join(",");
  useEffect(() => {
    if (!session || !pendingKey) return;
    const pending = pendingKey.split(",");
    const id = setInterval(() => {
      for (const docId of pending) {
        api.translationDocument(session.token, docId).then(
          ({ document }) => setDocs((all) => all.map((d) => (d.id === document.id ? document : d))),
          () => {},
        );
      }
    }, 4000);
    return () => clearInterval(id);
  }, [session, pendingKey]);

  if (!languages || languages === "off") return null;

  async function upload(file: File | undefined) {
    if (!session || !file) return;
    setError(null);
    setNotice(null);
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const type = translatableDocuments[ext];
    if (!type) return setError(t("translate.documents.unsupported"));
    if (file.size > MAX_TRANSLATION_DOCUMENT_BYTES) return setError(t("translate.documents.tooLarge"));
    setProgress(0);
    try {
      const { document } = await api.translateDocument(
        session.token,
        new Blob([file], { type }),
        { filename: file.name, target, formality },
        setProgress,
      );
      setDocs((all) => [document, ...all]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setProgress(null);
    }
  }

  async function download(doc: TranslationDocumentView) {
    if (!session) return;
    try {
      save(await api.translatedDocumentFile(session.token, doc.id), doc.filename);
    } catch (err) {
      setError(errorText(err));
    }
  }

  /** A translated PDF as a presentation in the Studio, ready to use in courses. */
  async function toPresentation(doc: TranslationDocumentView) {
    if (!session) return;
    setError(null);
    try {
      const blob = await api.translatedDocumentFile(session.token, doc.id);
      const pages = await pdfPages(blob);
      const { presentation } = await api.createPresentation(session.token, {
        kind: "pdf",
        title: doc.filename.replace(/\.pdf$/i, "").slice(0, 200),
      });
      await api.uploadPresentationFile(session.token, presentation.id, blob);
      await api.updatePresentation(session.token, presentation.id, { pages });
      setNotice(t("translate.documents.presentationSaved", { title: presentation.title }));
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function remove(doc: TranslationDocumentView) {
    if (!session || !(await askConfirm(t("translate.documents.deleteConfirm", { name: doc.filename })))) return;
    try {
      await api.deleteTranslationDocument(session.token, doc.id);
      setDocs((all) => all.filter((d) => d.id !== doc.id));
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("translate.documents.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("translate.documents.intro")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <TargetPicker
          languages={languages}
          target={target}
          formality={formality}
          onTarget={setTarget}
          onFormality={setFormality}
        />
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Button type="button" disabled={progress !== null || !target} onClick={() => input.current?.click()}>
        {progress !== null
          ? t("studio.uploading", { percent: Math.round(progress * 100) })
          : t("translate.documents.choose")}
      </Button>
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
      {docs.length > 0 && (
        <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-0 flex-1 font-medium break-words">{d.filename}</span>
              <Badge tone={d.status === "done" ? "green" : d.status === "failed" ? "amber" : "brand"}>
                {d.status === "translating" && d.secondsRemaining
                  ? t("translate.documents.remaining", { seconds: d.secondsRemaining })
                  : t(`translate.documents.statuses.${d.status}`)}
              </Badge>
              <span className="text-xs text-slate-500">
                {dateTime(d.createdAt)}
                {d.billedCharacters !== null && (
                  <> · {t("translate.documents.billed", { count: number(d.billedCharacters) })}</>
                )}
              </span>
              {d.status === "done" && (
                <>
                  <Button variant="ghost" className={SMALL} onClick={() => void download(d)}>
                    {t("translate.documents.download")}
                  </Button>
                  {d.contentType === "application/pdf" && (
                    <Button variant="ghost" className={SMALL} onClick={() => void toPresentation(d)}>
                      {t("translate.documents.asPresentation")}
                    </Button>
                  )}
                </>
              )}
              <Button variant="ghost" className={`${SMALL} text-red-600`} onClick={() => void remove(d)}>
                {t("translate.documents.delete")}
              </Button>
              {d.error && <p className="basis-full text-xs text-red-600">{d.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
