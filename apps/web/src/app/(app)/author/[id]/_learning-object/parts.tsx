"use client";
// The lesson form's parts by type: the editors of each kind of lesson, the video's Studio choice and the actions.

import { AssignmentEditor } from "@/components/assignments";
import { PolicyEditor } from "@/components/policies";
import { ScormImport } from "@/components/scorm-player";
import { ExternalLearningEditor } from "@/components/external-learning";
import { ReadingPictureField } from "@/components/author/reading-picture";
import { MarkdownEditor } from "@/components/markdown-editor";
import { SessionContentPicker } from "@/components/live-attendance";
import { authorableLearningObjectTypes, type LearningObjectType } from "@academy/contracts";
import { TranslateLessonBar } from "@/components/translation";
import { Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { type MessageKey } from "@/lib/i18n";
import { itemTitle } from "@/components/studio/library";
import type { View } from "./use-view";

/** A live session item: which sessions or series it stands for. */
export function SessionPicker({ v }: { v: View }) {
  const { module, sessionContent, setSessionContent, type, session } = v;
  return (
    <>
      {type === "session" && session && (
        <SessionContentPicker
          token={session.token}
          courseId={module.courseId}
          value={sessionContent}
          onChange={setSessionContent}
        />
      )}
    </>
  );
}

/** The item's type, title and minutes. */
export function TypeTitleFields({ v }: { v: View }) {
  const { item, type, setType, title, setTitle, minutes, setMinutes, t } = v;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[180px_1fr_100px] [&>*]:min-w-0">
        <Field label={t("author.item.type")}>
          <Select value={type} disabled={!!item} onChange={(e) => setType(e.target.value as LearningObjectType)}>
            {(item ? [item.type] : authorableLearningObjectTypes).map((type) => (
              <option key={type} value={type}>
                {t(`common.types.${type}` as MessageKey)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("author.item.title")}>
          <Input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("author.item.titlePlaceholder")}
          />
        </Field>
        {type !== "video" && (
          <Field label={t("author.item.minutes")}>
            <Input type="number" min={0} max={240} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </Field>
        )}
      </div>
    </>
  );
}

/** The editors of an assignment, a policy, SCORM, an external tool, and a reading. */
export function TypeEditors({ v }: { v: View }) {
  const { module, item, type, body, setBody, picture, setPicture, assignment, setAssignment, policy, setPolicy, t } = v;
  return (
    <>
      {type === "assignment" && <AssignmentEditor value={assignment} onChange={setAssignment} />}
      {type === "policy" && <PolicyEditor value={policy} onChange={setPolicy} />}
      {type === "scorm" &&
        (item ? (
          <ScormImport learningObjectId={item.id} onImported={() => undefined} />
        ) : (
          <p className="text-sm text-slate-500">{t("author.scorm.saveFirst")}</p>
        ))}
      {type === "external" &&
        (item ? (
          <ExternalLearningEditor learningObjectId={item.id} content={item.content} />
        ) : (
          <p>{t("standards.saveFirst")}</p>
        ))}
      {type === "reading" && (
        <>
          <ReadingPictureField courseId={module.courseId} value={picture} onChange={setPicture} />
          <Field label={t("author.item.text")} hint={t("author.format.hint")}>
            <MarkdownEditor
              rows={14}
              maxLength={100_000}
              value={body}
              onChange={setBody}
              course={module.courseId}
              stagePicture={picture}
            />
          </Field>
        </>
      )}
    </>
  );
}

/** A new video item: a finished Studio recording instead of an upload. */
export function VideoFields({ v }: { v: View }) {
  const { item, type, studio, fromStudio, setFromStudio, t } = v;
  return (
    <>
      {type === "video" && !item && studio && (
        <Field label={t("studio.picker.label")}>
          <Select value={fromStudio} onChange={(e) => setFromStudio(e.target.value)} className="sm:max-w-md">
            <option value="">{studio.length ? t("studio.picker.none") : t("studio.picker.empty")}</option>
            {studio.map((v) => (
              <option key={v.id} value={v.id}>
                {itemTitle(v)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {type === "video" && !item && !fromStudio && (
        <p className="text-xs text-slate-500">{t("author.item.videoHint")}</p>
      )}
    </>
  );
}

/** Translating the item, the error, save and cancel. */
export function FormActions({ v }: { v: View }) {
  const { item, onDone, error, busy, t, valid } = v;
  return (
    <>
      {item && <TranslateLessonBar item={item} onDone={onDone} />}
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" disabled={!valid || busy}>
          {item
            ? busy
              ? t("common.saving")
              : t("common.save")
            : busy
              ? t("author.item.adding")
              : t("author.item.add")}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </>
  );
}
