"use client";

// The course studio's archive tab: archived courses to restore or delete for good.
import { useCallback, useEffect, useState } from "react";
import type { CourseRemoval, CourseSummary } from "@academy/contracts";
import { CourseRemovalDialog } from "@/components/author/course-removal";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The course studio's tab "Archive" (ADR 0566): the archived courses, each to restore (back as it was) or to delete
 * (into the trash, after the confirmation). A course a moderation decision archived stays there.
 */
export function ArchivedCourses({ token, onRestored }: { token: string; onRestored: () => void }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CourseSummary | null>(null);
  const [removal, setRemoval] = useState<CourseRemoval | null>(null);

  const load = useCallback(() => {
    api.courseLifecycle.archived(token).then(
      (r) => setCourses(r.courses),
      (err) => setError(errorText(err)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function restore(c: CourseSummary) {
    setError(null);
    try {
      await api.courseLifecycle.change(token, c.id, "unarchive");
      load();
      onRestored();
    } catch (err) {
      setError(errorText(err));
    }
  }
  function askDelete(c: CourseSummary) {
    setError(null);
    setRemoval(null);
    setDeleting(c);
    api.courseLifecycle.removal(token, c.id).then(
      (r) => setRemoval(r.removal),
      (err) => setError(errorText(err)),
    );
  }
  async function remove() {
    if (!deleting) return;
    setError(null);
    try {
      await api.courseLifecycle.remove(token, deleting.id);
      load();
    } catch (err) {
      setError(errorText(err));
      throw err;
    }
  }

  return (
    <section className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">{t("courseLifecycle.archiveTab.intro")}</p>
      {!deleting && <ErrorText error={error} />}
      {courses === null && !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      {courses?.length === 0 && <p className="text-sm text-slate-500">{t("courseLifecycle.archiveTab.empty")}</p>}
      <ul className="space-y-3">
        {courses?.map((c) => (
          <li key={c.id}>
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{c.title}</p>
                <p className="text-xs text-slate-500">
                  {c.archiveReason === "author" ? (
                    t(
                      c.status === "archived" && c.publishedAt
                        ? "courseLifecycle.archiveTab.wasPublished"
                        : "courseLifecycle.archiveTab.wasDraft",
                      {
                        date: c.publishedAt ? date(c.publishedAt) : "",
                      },
                    )
                  ) : (
                    <Badge tone="amber">{t("courseLifecycle.archiveTab.moderation")}</Badge>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                {c.archiveReason === "author" && (
                  <Button variant="secondary" onClick={() => void restore(c)}>
                    {t("courseLifecycle.unarchive.button")}
                  </Button>
                )}
                <Button variant="ghost" className="text-red-600" onClick={() => askDelete(c)}>
                  {t("courseLifecycle.delete.button")}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <CourseRemovalDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        mode="delete"
        removal={removal}
        onConfirm={remove}
        error={error}
      />
    </section>
  );
}
