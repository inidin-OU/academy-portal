"use client";

import Link from "next/link";
import { useState } from "react";
import type { CourseDetail } from "@academy/contracts";
import { Button, buttonClass, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

/**
 * Shown to trainers in the learner views of a course that isn't published yet: they are trying it
 * as a learner would, can go back to the editor, and can start over.
 */
export function PreviewBanner({ course, onReset }: { course: CourseDetail; onReset: () => void }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!session || !can(session.user, "teach") || course.status === "published") return null;

  async function reset() {
    if (!session || !(await askConfirm(t("course.preview.resetConfirm")))) return;
    setBusy(true);
    setError(null);
    try {
      await api.resetMyProgress(session.token, course.id);
      onReset();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
      role="status"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-64">
          <span className="font-semibold">{t("course.preview.title")}</span> {t("course.preview.text")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => void reset()}>
            {t("course.preview.reset")}
          </Button>
          <Link href={`/author/${course.id}#content`} className={buttonClass("secondary", "px-3 py-1.5 text-xs")}>
            {t("course.preview.back")}
          </Link>
        </div>
      </div>
      <ErrorText error={error} />
    </div>
  );
}
