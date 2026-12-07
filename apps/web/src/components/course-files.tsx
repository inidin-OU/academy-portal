"use client";

import { ReportButton } from "@/components/report-content";
import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { useCallback, useEffect, useRef, useState } from "react";
import { COURSE_FILE_MAX_BYTES, COURSE_FILE_TYPES, type CourseFile } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { downloadThroughPass } from "@/lib/media-pass";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

/** "1.2 MB", "340 KB". */
export function useFileSize() {
  const { number } = useI18n();
  return (bytes: number) =>
    bytes >= 1024 * 1024
      ? `${number(Math.round((bytes / 1024 / 1024) * 10) / 10)} MB`
      : `${number(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

const ACCEPT = Object.keys(COURSE_FILE_TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

function useCourseFiles(courseId: string) {
  const { session } = useAuth();
  const errorText = useErrorText();
  const [files, setFiles] = useState<CourseFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!session) return;
    api.courseFiles(session.token, courseId).then(
      (r) => setFiles(r.files),
      (e) => setError(errorText(e)),
    );
  }, [session, courseId, errorText]);
  useEffect(load, [load]);
  return { files, error, setError, load };
}

function FileRow({ file, onDelete }: { file: CourseFile; onDelete?: () => void }) {
  const { t, date } = useI18n();
  const { session } = useAuth();
  const size = useFileSize();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <a
        href={apiUrl(file.url)}
        onClick={downloadThroughPass(session?.token, file.url)}
        className="min-w-0 flex-1 font-medium break-words text-brand-600 hover:underline"
        download={file.name}
      >
        {file.name}
      </a>
      <AiFileBadge ai={file.aiGenerated} />
      <span className="text-xs text-slate-500">
        {size(file.sizeBytes)} · {date(file.createdAt)}
      </span>
      {onDelete ? (
        <button type="button" className="text-xs text-slate-500 hover:text-red-600 hover:underline" onClick={onDelete}>
          {t("common.delete")}
        </button>
      ) : (
        <ReportButton kind="course_file" id={file.id} label={file.name} />
      )}
    </li>
  );
}

/** Course editor: handouts the course's learners can download (they also appear in their Downloads). */
export function CourseFilesEditor({ courseId }: { courseId: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const { files, error, setError, load } = useCourseFiles(courseId);
  const [progress, setProgress] = useState<number | null>(null);
  const [ai, setAi] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function upload(list: FileList | null) {
    if (!session || !list?.length) return;
    setError(null);
    try {
      for (const file of Array.from(list)) {
        if (file.size > COURSE_FILE_MAX_BYTES)
          throw new Error(t("portal.downloads.handouts.tooLarge", { name: file.name }));
        setProgress(0);
        await api.uploadCourseFile(session.token, courseId, file, setProgress, ai);
      }
      load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(file: CourseFile) {
    if (!session || !(await askConfirm(t("portal.downloads.handouts.deleteConfirm", { name: file.name })))) return;
    try {
      await api.deleteCourseFile(session.token, courseId, file.id);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{t("portal.downloads.handouts.title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("portal.downloads.handouts.editorHint")}</p>
        </div>
        <label>
          <input
            ref={input}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(e) => void upload(e.target.files)}
            disabled={progress !== null}
          />
          <Button type="button" variant="secondary" disabled={progress !== null} onClick={() => input.current?.click()}>
            {progress !== null
              ? t("portal.downloads.handouts.uploading", { percent: Math.round(progress * 100) })
              : t("portal.downloads.handouts.add")}
          </Button>
        </label>
      </div>
      <AiUploadCheck checked={ai} onChange={setAi} disabled={progress !== null} />
      <ErrorText error={error} />
      {files && files.length === 0 && <p className="text-sm text-slate-500">{t("portal.downloads.handouts.none")}</p>}
      {files && files.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {files.map((f) => (
            <FileRow key={f.id} file={f} onDelete={() => void remove(f)} />
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Course page: the handouts, when there are any. */
export function CourseHandouts({ courseId }: { courseId: string }) {
  const { t } = useI18n();
  const { files } = useCourseFiles(courseId);
  if (!files?.length) return null;
  return (
    <Card>
      <h2 className="font-medium">{t("portal.downloads.handouts.title")}</h2>
      <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {files.map((f) => (
          <FileRow key={f.id} file={f} />
        ))}
      </ul>
    </Card>
  );
}
