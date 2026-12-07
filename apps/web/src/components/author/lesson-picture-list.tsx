"use client";

import { useState } from "react";
import type { LessonPicture } from "@academy/contracts";
import { AiFileBadge } from "@/components/ai-upload";
import { useFileSize } from "@/components/course-files";
import { askConfirm } from "@/components/dialogs";
import { ProxiedImage } from "@/components/signed-in-media";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { API_URL } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Course editor → Overview → Cover and preview → Pictures in lesson texts (ADR 0562): the course's pictures, where
 * they are used, and Delete, which removes one at once and for good, also from recorded versions (they then show
 * its description). For a person in a picture who asks for it to go, and for room in the media storage. Pictures no
 * lesson uses go by themselves after 30 days. Loaded when opened.
 */
export function LessonPictureList({ token, courseId }: { token: string; courseId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const size = useFileSize();
  const [pictures, setPictures] = useState<LessonPicture[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () =>
    api.lessonPictures(token, courseId).then(
      (r) => setPictures(r.pictures),
      (err: unknown) => setError(errorText(err)),
    );

  async function remove(p: LessonPicture) {
    if (!(await askConfirm(t("author.pictures.deleteConfirm")))) return;
    setBusy(p.id);
    setError(null);
    try {
      await api.deleteLessonPicture(token, courseId, p.id);
      setPictures((list) => list?.filter((x) => x.id !== p.id) ?? null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <details
      className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
      onToggle={(e) => e.currentTarget.open && pictures === null && void load()}
    >
      <summary className="cursor-pointer text-sm font-medium">
        {t("author.pictures.title")}
        <span className="block text-xs font-normal text-slate-500">{t("author.pictures.summary")}</span>
      </summary>
      <div className="mt-3 space-y-2">
        {error && <ErrorText error={error} />}
        {pictures?.length === 0 && <p className="text-sm text-slate-500">{t("author.pictures.none")}</p>}
        <ul className="space-y-2">
          {pictures?.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 text-sm" data-testid="lesson-picture-row">
              <ProxiedImage src={`${API_URL}${p.url}`} className="h-12 w-16 shrink-0 rounded object-cover" lazy />
              <span className="min-w-0 flex-1">
                <span className="block">
                  {t("author.pictures.size", { width: p.width, height: p.height, size: size(p.sizeBytes) })}
                </span>
                <span className="block text-xs text-slate-500">
                  {p.lessons ? t("author.pictures.usedIn", { count: p.lessons }) : t("author.pictures.unused")}
                </span>
              </span>
              {p.inVersion && <Badge tone="slate">{t("author.pictures.inVersion")}</Badge>}
              <AiFileBadge ai={p.aiGenerated} />
              <Button variant="ghost" disabled={busy !== null} onClick={() => void remove(p)}>
                {t("author.pictures.delete")}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
