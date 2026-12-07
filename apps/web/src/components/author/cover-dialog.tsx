"use client";

import { useRef, useState } from "react";
import type { CourseDetail } from "@academy/contracts";
import { AiUploadCheck } from "@/components/ai-upload";
import { CoverCreditLine, CoverSources } from "@/components/cover-picker";
import { FormDialog } from "@/components/form-dialog";
import { LessonPictureList } from "@/components/author/lesson-picture-list";
import { Button, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Course editor → Overview → "Change cover": the cover image (upload, a library photo, a picture
 * made by AI), the preview video and the pictures in the lesson texts, in a window above the overview. Each choice
 * takes effect at once, as it did in the page; the window only closes.
 */
export function CoverDialog({
  token,
  course,
  videos,
  onChange,
  onClose,
}: {
  token: string;
  course: CourseDetail;
  videos: { id: string; title: string }[];
  onChange: (c: CourseDetail) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Said before the cover is chosen: a model made it (ADR 0317). */
  const [aiCover, setAiCover] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(key: string, fn: () => Promise<{ course: CourseDetail }>) {
    setBusy(key);
    setError(null);
    try {
      onChange((await fn()).course);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      testId="course-cover-dialog"
      title={t("author.overview.mediaTitle")}
      intro={t("author.overview.mediaHint")}
      busy={busy !== null}
      error={error}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void act("upload", () => api.uploadCover(token, course.id, f, aiCover));
          }}
        />
        <Button variant="secondary" disabled={busy !== null} onClick={() => file.current?.click()}>
          {busy === "upload"
            ? t("author.overview.uploading")
            : course.coverUrl
              ? t("author.overview.replaceImage")
              : t("author.overview.uploadImage")}
        </Button>
        <AiUploadCheck checked={aiCover} onChange={setAiCover} disabled={busy !== null} />
        {course.coverUrl && (
          <Button
            variant="ghost"
            disabled={busy !== null}
            onClick={() => act("remove", () => api.removeCover(token, course.id))}
          >
            {t("author.overview.removeImage")}
          </Button>
        )}
      </div>
      <p className="text-xs text-slate-500">{t("author.overview.imageHint")}</p>
      <CoverSources course={course} onChange={onChange} disabled={busy !== null} />
      <CoverCreditLine credit={course.coverCredit} />
      <Field
        label={t("author.overview.previewVideo")}
        hint={videos.length ? t("author.overview.previewHint") : t("author.overview.noVideos")}
      >
        <Select
          value={course.previewVideoId ?? ""}
          disabled={busy !== null || videos.length === 0}
          onChange={(e) => act("preview", () => api.setPreviewVideo(token, course.id, e.target.value || null))}
        >
          <option value="">{t("author.overview.previewNone")}</option>
          {videos.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title}
            </option>
          ))}
        </Select>
      </Field>
      <LessonPictureList token={token} courseId={course.id} />
    </FormDialog>
  );
}
