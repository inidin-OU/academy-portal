"use client";

// The confirmation window before a course is archived or deleted: what goes, what stays, what blocks it.
import type { CourseRemoval } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { useI18n } from "@/lib/i18n";

/**
 * The confirmation before archiving or deleting a course (ADR 0566): what disappears, what stays, and what stops it
 * now. With blockers the button is off and the window says what to end first.
 */
export function CourseRemovalDialog({
  open,
  onClose,
  mode,
  removal,
  onConfirm,
  error,
}: {
  open: boolean;
  onClose: () => void;
  mode: "archive" | "delete";
  removal: CourseRemoval | null;
  onConfirm: () => Promise<unknown>;
  error: string | null;
}) {
  const { t } = useI18n();
  const blockers = (removal?.blockers ?? []).filter((b) => mode === "delete" || !b.deleteOnly);
  const goes = removal?.goes;
  const stays = removal?.stays;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={t(`courseLifecycle.${mode}.confirmTitle`, { title: removal?.course.title ?? "" })}
      intro={t(`courseLifecycle.${mode}.confirmIntro`)}
      onSubmit={onConfirm}
      submitLabel={t(`courseLifecycle.${mode}.button`)}
      submitDisabled={!removal || blockers.length > 0}
      danger={mode === "delete"}
      error={error}
      focusFirstField={false}
    >
      {!removal && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      {blockers.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950">
          <p className="font-medium">{t("courseLifecycle.blocked")}</p>
          <ul className="mt-1 list-disc pl-5">
            {blockers.map((b) => (
              <li key={b.kind}>
                {t(`courseLifecycle.blockers.${b.kind}`)}
                {b.names.length > 0 && `: ${b.names.join(", ")}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {goes && stays && mode === "delete" && (
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="font-medium">{t("courseLifecycle.goes.title")}</p>
            <ul className="mt-1 list-disc pl-5 text-slate-600 dark:text-slate-300">
              <li>{t("courseLifecycle.goes.lessons", { count: goes.lessons })}</li>
              <li>{t("courseLifecycle.goes.files", { count: goes.files + goes.pictures })}</li>
              <li>{t("courseLifecycle.goes.learners", { count: goes.learners })}</li>
              <li>{t("courseLifecycle.goes.classes", { count: goes.classes })}</li>
              <li>{t("courseLifecycle.goes.versions", { count: goes.versions })}</li>
            </ul>
          </div>
          <div>
            <p className="font-medium">{t("courseLifecycle.stays.title")}</p>
            <ul className="mt-1 list-disc pl-5 text-slate-600 dark:text-slate-300">
              <li>{t("courseLifecycle.stays.trainingRecords", { count: stays.trainingRecords })}</li>
              <li>{t("courseLifecycle.stays.badges", { count: stays.badges })}</li>
              <li>{t("courseLifecycle.stays.orders", { count: stays.orders })}</li>
            </ul>
          </div>
        </div>
      )}
      {mode === "archive" && removal && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t("courseLifecycle.archive.learners", { count: removal.goes.learners })}
        </p>
      )}
    </FormDialog>
  );
}
