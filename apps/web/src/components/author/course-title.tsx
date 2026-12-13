"use client";

/** Course editor → header: renaming the course, beside its title. */

import { useState } from "react";
import type { CourseDetail, CourseSummary } from "@academy/contracts";
import { HEADER_LINK } from "@/components/author/course-description";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** "Edit title" and its window. A change is live at once, like the description. */
export function CourseTitleButton({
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
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const next = title.trim();

  async function save() {
    if (next === course.title) return true;
    setError(null);
    try {
      onChange((await api.courseSettings(token, course.id, { title: next })).course);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  function open() {
    setTitle(course.title);
    setError(null);
    dialog.show();
  }

  return (
    <>
      <button type="button" onClick={open} className={`text-sm ${HEADER_LINK}`} data-testid="edit-title">
        {t("author.courseTitle.edit")}
      </button>
      <FormDialog
        {...dialog.props}
        title={t("author.courseTitle.edit")}
        intro={t("author.courseTitle.hint")}
        onSubmit={save}
        submitDisabled={next.length < 2}
        error={error}
        dirty={title !== course.title}
        testId="course-title-dialog"
      >
        <Field label={t("author.list.courseTitle")}>
          <Input required minLength={2} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </FormDialog>
    </>
  );
}
