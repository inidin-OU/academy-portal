"use client";

// Manage → Organisation → Courses → "Status": every course an administrator may pause, archive or delete (ADR 0566).
import { useCallback, useEffect, useState } from "react";
import type { CourseRemoval, CourseSummary } from "@academy/contracts";
import { CourseRemovalDialog } from "@/components/author/course-removal";
import { lifecycleState } from "@/components/author/settings-nav";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { ListToolbar, matches } from "@/components/summary-list";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Change = "deactivate" | "reactivate" | "unarchive";
const TONE = { published: "green", draft: "slate", deactivated: "amber", archived: "slate" } as const;

/**
 * The organisation's courses with their state, for its administrators (the owner's decision of 04.12.2026: they may
 * deactivate, archive and delete every course of the organisation; trainers only their own, in the studio). Archiving
 * and deleting first show what goes, what stays and what stops it.
 */
export function ManagedCourses({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ course: CourseSummary; mode: "archive" | "delete" } | null>(null);
  const [removal, setRemoval] = useState<CourseRemoval | null>(null);

  const load = useCallback(() => {
    api.courseLifecycle.removable(token).then(
      (r) => setCourses(r.courses),
      (err) => setError(errorText(err)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function change(c: CourseSummary, action: Change) {
    setError(null);
    if (action === "deactivate" && !(await askConfirm(t("courseLifecycle.deactivate.confirm", { title: c.title }))))
      return;
    try {
      await api.courseLifecycle.change(token, c.id, action);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }
  function ask(course: CourseSummary, mode: "archive" | "delete") {
    setError(null);
    setRemoval(null);
    setDialog({ course, mode });
    api.courseLifecycle.removal(token, course.id).then(
      (r) => setRemoval(r.removal),
      (err) => setError(errorText(err)),
    );
  }
  async function confirmed() {
    if (!dialog) return;
    setError(null);
    try {
      if (dialog.mode === "archive") await api.courseLifecycle.change(token, dialog.course.id, "archive");
      else await api.courseLifecycle.remove(token, dialog.course.id);
      load();
    } catch (err) {
      setError(errorText(err));
      throw err;
    }
  }

  const shown = (courses ?? []).filter((c) => matches(search, c.title, c.summary));
  return (
    <section className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">{t("courseLifecycle.admin.intro")}</p>
      {!dialog && <ErrorText error={error} />}
      {courses && courses.length > 0 && (
        <ListToolbar search={search} onSearch={setSearch} count={courses.length} shown={shown.length} />
      )}
      {courses === null && !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      {courses?.length === 0 && <p className="text-sm text-slate-500">{t("courseLifecycle.admin.empty")}</p>}
      <ul className="space-y-3">
        {shown.map((c) => (
          <li key={c.id}>
            <CourseRow course={c} onChange={(a) => void change(c, a)} onAsk={(mode) => ask(c, mode)} />
          </li>
        ))}
      </ul>
      <CourseRemovalDialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        mode={dialog?.mode ?? "archive"}
        removal={removal}
        onConfirm={confirmed}
        error={error}
      />
    </section>
  );
}

/** One course: its title, state and the steps open to it now. */
function CourseRow({
  course: c,
  onChange,
  onAsk,
}: {
  course: CourseSummary;
  onChange: (action: Change) => void;
  onAsk: (mode: "archive" | "delete") => void;
}) {
  const { t } = useI18n();
  const state = lifecycleState(c);
  const archived = c.status === "archived";
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-medium">{c.title}</p>
        <Badge tone={TONE[state]}>{t(`courseLifecycle.meta.${state}`)}</Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        {state === "published" && (
          <Button variant="secondary" onClick={() => onChange("deactivate")}>
            {t("courseLifecycle.deactivate.button")}
          </Button>
        )}
        {state === "deactivated" && (
          <Button variant="secondary" onClick={() => onChange("reactivate")}>
            {t("courseLifecycle.reactivate.button")}
          </Button>
        )}
        {!archived && (
          <Button variant="secondary" onClick={() => onAsk("archive")}>
            {t("courseLifecycle.archive.button")}
          </Button>
        )}
        {archived && c.archiveReason === "author" && (
          <Button variant="secondary" onClick={() => onChange("unarchive")}>
            {t("courseLifecycle.unarchive.button")}
          </Button>
        )}
        <Button variant="ghost" className="text-red-600" onClick={() => onAsk("delete")}>
          {t("courseLifecycle.delete.button")}
        </Button>
      </div>
    </Card>
  );
}
