"use client";
/**
 * In the quiz editor (ADR 0594): what a question shows besides its words (a picture of the course's lesson pictures,
 * a code example, or one of the organisation's diagrams) and the picture an answer may have. Pictures are described
 * and uploaded as the lesson texts' pictures are (ADR 0562); pictures and diagrams need the course, so a question
 * bank's questions show code only.
 */
import { useEffect, useRef, useState } from "react";
import {
  LESSON_PICTURE_TYPES,
  type DiagramSummary,
  type QuestionMedia,
  type QuestionPicture,
  type QuizQuestion,
} from "@academy/contracts";
import { LessonPictureDialog, droppedPicture, useLessonPictureUpload } from "@/components/author/lesson-picture-dialog";
import { ProxiedImage } from "@/components/signed-in-media";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { API_URL } from "@/lib/api-base";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

const K = "courseDesign.quizEditor";

/** Chooses a picture file, has it described and uploaded into the course, and hands over its address and words. */
function usePicturePicker(courseId: string, onPicked: (p: QuestionPicture) => void) {
  const upload = useLessonPictureUpload(courseId);
  const chooser = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  return {
    choose: () => chooser.current?.click(),
    elements: (
      <>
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
              onPicked({ url, alt });
            }}
          />
        )}
      </>
    ),
  };
}

/** The organisation's diagrams to choose from, read when the question shows one. */
function useDiagrams(on: boolean) {
  const { session } = useAuth();
  const [diagrams, setDiagrams] = useState<DiagramSummary[] | null>(null);
  useEffect(() => {
    if (!on || diagrams || !session) return;
    api.diagrams(session.token).then(
      (r) => setDiagrams(r.diagrams),
      () => setDiagrams([]),
    );
  }, [on, diagrams, session]);
  return diagrams;
}

/** "Shown with the question": none, a picture (with a course), code or a diagram, and its fields. */
export function QuestionMediaEditor({
  value,
  set,
  courseId,
}: {
  value: QuizQuestion;
  set: (patch: Partial<QuizQuestion>) => void;
  courseId?: string | undefined;
}) {
  const { t } = useI18n();
  const media = value.media;
  const kind = media?.kind ?? "";
  const diagrams = useDiagrams(kind === "diagram");
  const picker = usePicturePicker(courseId ?? "", (p) => set({ media: { kind: "picture", ...p } }));
  const choose = (k: string) => {
    if (k === "picture") return picker.choose();
    const next: QuestionMedia | undefined =
      k === "code"
        ? { kind: "code", language: "", code: "" }
        : k === "diagram"
          ? { kind: "diagram", diagramId: "" }
          : undefined;
    set({ media: next });
  };
  return (
    <div className="space-y-2">
      <Field label={t(`${K}.media`)} hint={t(`${K}.mediaHint`)}>
        <Select value={kind} onChange={(e) => choose(e.target.value)}>
          <option value="">{t(`${K}.mediaKinds.none`)}</option>
          {courseId && <option value="picture">{t(`${K}.mediaKinds.picture`)}</option>}
          <option value="code">{t(`${K}.mediaKinds.code`)}</option>
          {courseId && <option value="diagram">{t(`${K}.mediaKinds.diagram`)}</option>}
        </Select>
      </Field>
      {media?.kind === "picture" && (
        <div className="flex items-center gap-3">
          <ProxiedImage src={`${API_URL}${media.url}`} alt={media.alt} className="h-20 w-32 rounded-lg object-cover" />
          {courseId && (
            <Button type="button" variant="secondary" className="px-3 py-1.5 text-sm" onClick={picker.choose}>
              {t(`${K}.replacePicture`)}
            </Button>
          )}
        </div>
      )}
      {media?.kind === "code" && (
        <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
          <Field label={t(`${K}.language`)}>
            <Input
              value={media.language}
              maxLength={24}
              placeholder="python"
              onChange={(e) => set({ media: { ...media, language: e.target.value } })}
            />
          </Field>
          <Field label={t(`${K}.code`)}>
            <Textarea
              rows={6}
              maxLength={4000}
              spellCheck={false}
              className="font-mono text-sm"
              value={media.code}
              onChange={(e) => set({ media: { ...media, code: e.target.value } })}
            />
          </Field>
        </div>
      )}
      {media?.kind === "diagram" && (
        <Field label={t(`${K}.diagram`)}>
          <Select
            value={media.diagramId}
            onChange={(e) => set({ media: { kind: "diagram", diagramId: e.target.value } })}
          >
            <option value="">{t(`${K}.chooseDiagram`)}</option>
            {(diagrams ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {picker.elements}
    </div>
  );
}

/** An answer's picture: a small button to add one, or the picture with a button to take it away. */
export function OptionPicture({
  courseId,
  picture,
  onChange,
  n,
}: {
  courseId: string;
  picture: QuestionPicture | undefined;
  onChange: (p: QuestionPicture | undefined) => void;
  n: number;
}) {
  const { t } = useI18n();
  const picker = usePicturePicker(courseId, onChange);
  return (
    <>
      {picture ? (
        <button
          type="button"
          onClick={() => onChange(undefined)}
          aria-label={t(`${K}.removeOptionPicture`, { n })}
          title={t(`${K}.removeOptionPicture`, { n })}
          className="shrink-0"
        >
          <ProxiedImage src={`${API_URL}${picture.url}`} alt="" className="h-9 w-12 rounded object-cover" />
        </button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="shrink-0 px-2"
          aria-label={t(`${K}.addOptionPicture`, { n })}
          title={t(`${K}.addOptionPicture`, { n })}
          onClick={picker.choose}
        >
          🖼
        </Button>
      )}
      {picker.elements}
    </>
  );
}
