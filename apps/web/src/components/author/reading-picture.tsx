"use client";
/**
 * A reading's own picture in the lesson editor (ADR 0592): choose one (described and uploaded as the text's pictures
 * are, ADR 0562), place it above the text or beside it, replace or remove it. Shown in the course's design.
 */
import { useRef, useState } from "react";
import { LESSON_PICTURE_TYPES, stagePicturePlacements, type StagePicture } from "@academy/contracts";
import { LessonPictureDialog, droppedPicture, useLessonPictureUpload } from "@/components/author/lesson-picture-dialog";
import { ProxiedImage } from "@/components/signed-in-media";
import { Button, Select } from "@/components/ui";
import { API_URL } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";

const K = "courseDesign.reading";

/** The picture field of the course `courseId`'s reading: `value` none or the picture, `onChange` with the new one. */
export function ReadingPictureField({
  courseId,
  value,
  onChange,
}: {
  courseId: string;
  value: StagePicture | undefined;
  onChange: (p: StagePicture | undefined) => void;
}) {
  const { t } = useI18n();
  const upload = useLessonPictureUpload(courseId);
  const chooser = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium text-slate-700">{t(`${K}.picture`)}</legend>
      <p className="text-xs text-slate-500">{t(`${K}.pictureHint`)}</p>
      <div className="flex flex-wrap items-start gap-3">
        {value && (
          <ProxiedImage
            src={`${API_URL}${value.url}`}
            alt={value.alt}
            className="h-20 w-32 rounded-lg border border-slate-200 object-cover"
          />
        )}
        <div className="flex flex-wrap items-end gap-2">
          <Button
            type="button"
            variant="secondary"
            className="px-3 py-1.5 text-sm"
            onClick={() => chooser.current?.click()}
          >
            {value ? t(`${K}.replace`) : t(`${K}.choose`)}
          </Button>
          {value && (
            <>
              <Select
                aria-label={t(`${K}.placement`)}
                value={value.placement}
                onChange={(e) => onChange({ ...value, placement: e.target.value as StagePicture["placement"] })}
              >
                {stagePicturePlacements.map((p) => (
                  <option key={p} value={p}>
                    {t(`${K}.placements.${p}`)}
                  </option>
                ))}
              </Select>
              <Button type="button" variant="ghost" className="px-3 py-1.5 text-sm" onClick={() => onChange(undefined)}>
                {t(`${K}.remove`)}
              </Button>
            </>
          )}
        </div>
      </div>
      <input
        ref={chooser}
        type="file"
        accept={LESSON_PICTURE_TYPES.join(",")}
        hidden
        onChange={(e) => {
          setFile(droppedPicture(e.target.files));
          e.target.value = "";
        }}
      />
      {file && (
        <LessonPictureDialog
          file={file}
          upload={upload}
          onClose={() => setFile(null)}
          onInsert={(url, alt) => {
            setFile(null);
            onChange({ url, alt, placement: value?.placement ?? "top" });
          }}
        />
      )}
    </fieldset>
  );
}
