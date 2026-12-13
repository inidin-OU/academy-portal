"use client";

/** Course editor → header: the course's description under its title; adding, editing and deleting it. */

import { useState } from "react";
import type { CourseDetail, CourseSummary } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { MoreText } from "@/components/more-text";
import { ErrorText, Field, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** A text button in the editor's header, for the title and the description. */
export const HEADER_LINK = "font-semibold text-teal-600 hover:underline disabled:opacity-50 dark:text-teal-400";

/** The description as learners read it, with its buttons. A change is live at once, like the cover. */
export function CourseDescription({
  token,
  course,
  onChange,
}: {
  token: string;
  course: CourseDetail;
  onChange: (c: CourseSummary) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Saves the description (empty: none); false when it failed, so the window stays open. */
  async function save(summary: string) {
    setBusy(true);
    setError(null);
    try {
      onChange((await api.courseSettings(token, course.id, { summary })).course);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function open() {
    setText(course.summary);
    setError(null);
    dialog.show();
  }

  async function remove() {
    const confirmed = await askConfirm(t("author.description.deleteConfirm"), {
      title: t("author.description.delete"),
      confirm: t("author.description.delete"),
    });
    if (confirmed) await save("");
  }

  return (
    <div className="mt-1 max-w-2xl">
      {course.summary && (
        <MoreText text={course.summary} className="whitespace-pre-line text-slate-600 dark:text-slate-400" />
      )}
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <button type="button" onClick={open} disabled={busy} className={HEADER_LINK} data-testid="edit-description">
          {course.summary ? t("author.description.edit") : t("author.description.add")}
        </button>
        {course.summary && (
          <button type="button" onClick={() => void remove()} disabled={busy} className={HEADER_LINK}>
            {t("author.description.delete")}
          </button>
        )}
      </div>
      {!dialog.open && <ErrorText error={error} />}
      <FormDialog
        {...dialog.props}
        title={course.summary ? t("author.description.edit") : t("author.description.add")}
        intro={t("author.description.hint")}
        onSubmit={() => save(text)}
        error={error}
        dirty={text !== course.summary}
        testId="course-description-dialog"
      >
        <Field label={t("author.description.title")} hint={t("author.description.limit")}>
          <Textarea
            rows={8}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("author.list.summaryPlaceholder")}
          />
        </Field>
      </FormDialog>
    </div>
  );
}
