"use client";

// The course settings' status card: pause, reactivate, archive or delete a course (ADR 0566).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { CourseRemoval, CourseSummary } from "@academy/contracts";
import { CourseRemovalDialog } from "@/components/author/course-removal";
import { askConfirm } from "@/components/dialogs";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { ApiRequestError } from "@/lib/api-base";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Action = "deactivate" | "reactivate" | "archive" | "unarchive";

/**
 * Whether this person may change the course's state (a trainer their own courses, administrators every course: the
 * owner's decision of 04.12.2026): asked of the server, which answers 403 for another trainer's course. Null while
 * it is asked.
 */
function useMayChange(token: string | undefined, courseId: string): boolean | null {
  const [may, setMay] = useState<boolean | null>(null);
  useEffect(() => {
    if (!token) return;
    let live = true;
    api.courseLifecycle.removal(token, courseId).then(
      () => live && setMay(true),
      (err) => live && setMay(!(err instanceof ApiRequestError && (err.status === 403 || err.status === 404))),
    );
    return () => {
      live = false;
    };
  }, [token, courseId]);
  return may;
}

/**
 * The course settings' part "Status" (ADR 0566): pause the course (deactivate, reactivate with one click), archive it
 * or delete it. Archiving and deleting first show what goes, what stays and what stops it (`CourseRemovalDialog`).
 */
export function CourseLifecycleCard({
  course,
  onChanged,
}: {
  course: CourseSummary;
  onChanged: (course: CourseSummary) => void;
}) {
  const { t, date } = useI18n();
  const { session } = useAuth();
  const router = useRouter();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"archive" | "delete" | null>(null);
  const [removal, setRemoval] = useState<CourseRemoval | null>(null);
  const token = session?.token;
  const may = useMayChange(token, course.id);
  if (!token) return null;
  if (may === false)
    return (
      <Card>
        <h2 className="text-lg font-semibold">{t("courseLifecycle.part")}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t("courseLifecycle.notYours")}</p>
      </Card>
    );

  const archived = course.status === "archived";
  const paused = !!course.deactivatedAt;

  async function run(action: Action) {
    setError(null);
    try {
      onChanged((await api.courseLifecycle.change(token!, course.id, action)).course);
    } catch (err) {
      setError(errorText(err));
      throw err;
    }
  }
  async function open(mode: "archive" | "delete") {
    setError(null);
    setRemoval(null);
    setDialog(mode);
    api.courseLifecycle.removal(token!, course.id).then(
      (r) => setRemoval(r.removal),
      (err) => setError(errorText(err)),
    );
  }
  async function confirmed() {
    if (dialog === "archive") return run("archive");
    setError(null);
    try {
      await api.courseLifecycle.remove(token!, course.id);
      router.push("/author");
    } catch (err) {
      setError(errorText(err));
      throw err;
    }
  }

  const state = archived
    ? course.archiveReason === "author"
      ? t("courseLifecycle.state.archived")
      : t("courseLifecycle.state.moderation")
    : paused
      ? t("courseLifecycle.state.deactivated", { date: date(course.deactivatedAt!) })
      : course.status === "published"
        ? t("courseLifecycle.state.active")
        : t("courseLifecycle.state.draft");

  return (
    <Card className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">{t("courseLifecycle.part")}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{state}</p>
      </div>
      {!archived && (
        <section className="space-y-2">
          <h3 className="font-medium">
            {t(paused ? "courseLifecycle.reactivate.title" : "courseLifecycle.deactivate.title")}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t(paused ? "courseLifecycle.reactivate.text" : "courseLifecycle.deactivate.text")}
          </p>
          {paused ? (
            <Button variant="secondary" onClick={() => run("reactivate").catch(() => {})}>
              {t("courseLifecycle.reactivate.button")}
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={course.status !== "published"}
              onClick={async () => {
                if (
                  await askConfirm(t("courseLifecycle.deactivate.confirm", { title: course.title }), {
                    confirm: t("courseLifecycle.deactivate.button"),
                  })
                )
                  await run("deactivate").catch(() => {});
              }}
            >
              {t("courseLifecycle.deactivate.button")}
            </Button>
          )}
          {!paused && course.status !== "published" && (
            <p className="text-xs text-slate-500">{t("courseLifecycle.deactivate.onlyPublished")}</p>
          )}
        </section>
      )}
      <section className="space-y-2">
        <h3 className="font-medium">
          {t(archived ? "courseLifecycle.unarchive.title" : "courseLifecycle.archive.title")}
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t(archived ? "courseLifecycle.unarchive.text" : "courseLifecycle.archive.text")}
        </p>
        {archived ? (
          <Button
            variant="secondary"
            disabled={course.archiveReason !== "author"}
            onClick={() => run("unarchive").catch(() => {})}
          >
            {t("courseLifecycle.unarchive.button")}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => open("archive")}>
            {t("courseLifecycle.archive.button")}
          </Button>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="font-medium">{t("courseLifecycle.delete.title")}</h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("courseLifecycle.delete.text")}</p>
        <Button variant="secondary" className="text-red-700 dark:text-red-300" onClick={() => open("delete")}>
          {t("courseLifecycle.delete.button")}
        </Button>
      </section>
      {!dialog && <ErrorText error={error} />}
      <CourseRemovalDialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        mode={dialog ?? "archive"}
        removal={removal}
        onConfirm={confirmed}
        error={error}
      />
    </Card>
  );
}
