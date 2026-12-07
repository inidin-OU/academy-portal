"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from "react";
import { LESSON_PICTURE_MAX_BYTES, LESSON_PICTURE_TYPES } from "@academy/contracts";
import { AiUploadCheck } from "@/components/ai-upload";
import { FormDialog } from "@/components/form-dialog";
import { Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { pictureAlt, type Selection } from "@/lib/markdown-format";
import { useErrorText } from "@/lib/use-error-text";

/** Uploads a picture for a lesson text and answers its address (ADR 0562). */
export type PictureUpload = (file: File, ai: boolean, onProgress: (fraction: number) => void) => Promise<string>;

/** The picture a drop or a paste brings, if it is one we take (JPEG, PNG, WebP); null for anything else. */
export function droppedPicture(files: FileList | null | undefined): File | null {
  const file = files?.[0];
  return file && (LESSON_PICTURE_TYPES as readonly string[]).includes(file.type) ? file : null;
}

/**
 * Lesson editor → text toolbar → Picture (or a picture dropped or pasted into the text): the picture shown as picked,
 * its description (required: screen readers read it, and it stands where the picture can't be shown), or "only
 * decoration", and whether a model made it. Insert uploads it; the text gets `![description](address)` where the
 * cursor was. Not a form of its own: the editor sits in the lesson's form.
 */
export function LessonPictureDialog({
  file,
  upload,
  onInsert,
  onClose,
}: {
  file: File;
  upload: PictureUpload;
  onInsert: (url: string, alt: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [alt, setAlt] = useState("");
  const [decorative, setDecorative] = useState(false);
  const [ai, setAi] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The picked file shown before it is uploaded, read on this device (no address of ours or anyone's).
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => setPicked(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);

  const tooLarge = file.size > LESSON_PICTURE_MAX_BYTES;
  const words = pictureAlt(alt);
  const ready = !tooLarge && (decorative || words.length > 0) && progress === null;

  async function insert() {
    if (!ready) return;
    setError(null);
    setProgress(0);
    try {
      const url = await upload(file, ai, setProgress);
      onInsert(url, decorative ? "" : words);
    } catch (err) {
      setError(errorText(err));
      setProgress(null);
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      size="md"
      testId="lesson-picture-dialog"
      title={t("author.picture.title")}
      intro={t("author.picture.intro")}
      busy={progress !== null}
      error={error ?? (tooLarge ? t("errors.image_too_large") : null)}
      dirty={words.length > 0}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={progress !== null}>
            {t("common.cancel")}
          </Button>
          <Button type="button" onClick={() => void insert()} disabled={!ready} data-testid="lesson-picture-insert">
            {progress === null
              ? t("author.picture.insert")
              : t("author.picture.uploading", { percent: Math.round(progress * 100) })}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {picked && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={picked}
            alt=""
            className="max-h-56 max-w-full rounded-lg border border-slate-200 object-contain dark:border-slate-700"
          />
        )}
        <Field label={t("author.picture.alt")} hint={t("author.picture.altHint")}>
          <Input
            value={alt}
            maxLength={250}
            required={!decorative}
            disabled={decorative}
            onChange={(e) => setAlt(e.target.value)}
            data-testid="lesson-picture-alt"
          />
        </Field>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            className="mt-1 shrink-0"
            checked={decorative}
            onChange={(e) => setDecorative(e.target.checked)}
          />
          <span>
            {t("author.picture.decorative")}
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              {t("author.picture.decorativeHint")}
            </span>
          </span>
        </label>
        <AiUploadCheck checked={ai} onChange={setAi} />
        <p className="text-xs text-slate-500 dark:text-slate-400">{t("author.picture.kept")}</p>
      </div>
    </FormDialog>
  );
}

/** How a course's lesson texts upload their pictures: with the person's session, into the course (ADR 0562). */
export function useLessonPictureUpload(courseId: string): PictureUpload {
  const { session } = useAuth();
  const token = session?.token ?? "";
  return useCallback(
    async (file, ai, onProgress) => (await api.uploadLessonPicture(token, courseId, file, ai, onProgress)).picture.url,
    [token, courseId],
  );
}

/**
 * A Markdown field's pictures (ADR 0562), for the course `courseId` (none: the field takes no pictures): the
 * toolbar's Picture button (`choose`), a picture dropped or pasted into the field (`fieldProps`), and the window that
 * describes and uploads it (`elements`). `insert` puts the uploaded picture where the cursor was.
 */
export function usePictureField(
  courseId: string | undefined,
  area: RefObject<HTMLTextAreaElement | null>,
  insert: (url: string, alt: string, at: Selection) => void,
) {
  const upload = useLessonPictureUpload(courseId ?? "");
  const chooser = useRef<HTMLInputElement>(null);
  /** The picture being described and uploaded, and where the cursor was. */
  const [placing, setPlacing] = useState<{ file: File; at: Selection } | null>(null);
  const place = (file: File | null) => {
    const el = area.current;
    if (file && el) setPlacing({ file, at: { start: el.selectionStart, end: el.selectionEnd } });
  };
  const take = (e: { preventDefault(): void }, files: FileList | null) => {
    const file = droppedPicture(files);
    if (!file) return;
    e.preventDefault();
    place(file);
  };
  if (!courseId) return { on: false, choose: () => undefined, fieldProps: {}, elements: null };
  return {
    on: true,
    choose: () => chooser.current?.click(),
    fieldProps: {
      onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => take(e, e.clipboardData.files),
      onDrop: (e: DragEvent<HTMLTextAreaElement>) => take(e, e.dataTransfer.files),
      onDragOver: (e: DragEvent<HTMLTextAreaElement>) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      },
    },
    elements: (
      <>
        <input
          ref={chooser}
          type="file"
          accept={LESSON_PICTURE_TYPES.join(",")}
          hidden
          onChange={(e) => {
            place(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        {placing && (
          <LessonPictureDialog
            file={placing.file}
            upload={upload}
            onClose={() => setPlacing(null)}
            onInsert={(url, alt) => {
              setPlacing(null);
              insert(url, alt, placing.at);
            }}
          />
        )}
      </>
    ),
  };
}
