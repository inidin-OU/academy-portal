"use client";

import { useCallback, useEffect, useState } from "react";
import type { CourseFreshness, CourseSourceAlertView, LessonRevisionView } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const POLL_MS = 4000;
const SMALL = "px-2 py-1 text-xs";
const pending = (r: LessonRevisionView) => r.status === "queued" || r.status === "running";

/** A course's outdated lessons and their revisions (ADR 0019), followed while revisions are being drafted. */
export function useCourseFreshness(token: string | null, courseId: string, enabled: boolean) {
  const [freshness, setFreshness] = useState<CourseFreshness>({ alerts: [], revisions: [] });
  const reload = useCallback(() => {
    if (!token || !enabled) return;
    api.companyKnowledge.freshness(token, courseId).then(setFreshness, () => {});
  }, [token, courseId, enabled]);
  useEffect(reload, [reload]);
  const drafting = freshness.revisions.some(pending);
  useEffect(() => {
    if (!drafting) return;
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [drafting, reload]);
  return { freshness, reload };
}

/** The notice at the top of a course with outdated lessons. */
export function CourseFreshnessNotice({ freshness }: { freshness: CourseFreshness }) {
  const { t } = useI18n();
  const lessons = new Set(freshness.alerts.map((a) => a.learningObjectId)).size;
  if (!lessons) return null;
  return (
    <p
      className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
      data-testid="freshness-notice"
    >
      {t("knowledge.freshness.summary", { count: lessons })}
    </p>
  );
}

/**
 * A lesson whose sources changed: why, and what to do — draft it again (then apply or dismiss the
 * draft), or confirm it is current after editing it oneself.
 */
export function LessonFreshness({
  token,
  courseId,
  lessonId,
  alerts,
  revision,
  onChanged,
}: {
  token: string;
  courseId: string;
  lessonId: string;
  alerts: CourseSourceAlertView[];
  revision: LessonRevisionView | undefined;
  onChanged: (lessonChanged: boolean) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!alerts.length && !revision) return null;

  const run = async (action: () => Promise<unknown>, lessonChanged = false) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged(lessonChanged);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mt-2 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40"
      data-testid="lesson-freshness"
    >
      <ul className="space-y-1 text-amber-900 dark:text-amber-200">
        {alerts.map((a) => (
          <li key={a.id}>
            {t(a.kind === "gone" ? "knowledge.freshness.gone" : "knowledge.freshness.changed")}{" "}
            {a.document.link && /^https?:\/\//.test(a.document.link) ? (
              <a className="font-medium underline" href={a.document.link} target="_blank" rel="noopener noreferrer">
                {a.document.title}
              </a>
            ) : (
              <span className="font-medium">{a.document.title}</span>
            )}
          </li>
        ))}
      </ul>
      {revision && pending(revision) && (
        <p className="text-xs text-slate-600 dark:text-slate-400">{t("knowledge.freshness.revising")}</p>
      )}
      {revision?.status === "failed" && (
        <p className="text-xs text-red-700 dark:text-red-400">
          {t("knowledge.freshness.failed", { error: revision.error ?? "" })}
        </p>
      )}
      {revision?.status === "ready" && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{t("knowledge.freshness.ready")}</p>
          {showDraft && (
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-white p-3 font-sans text-xs dark:border-slate-700 dark:bg-slate-900">
              {revision.body}
            </pre>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" className={SMALL} onClick={() => setShowDraft((s) => !s)}>
              {showDraft ? t("knowledge.freshness.hideDraft") : t("knowledge.freshness.showDraft")}
            </Button>
            <Button
              type="button"
              className={SMALL}
              disabled={busy}
              onClick={() => void run(() => api.companyKnowledge.applyRevision(token, revision.id), true)}
            >
              {t("knowledge.freshness.apply")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className={SMALL}
              disabled={busy}
              onClick={() => void run(() => api.companyKnowledge.dismissRevision(token, revision.id))}
            >
              {t("knowledge.freshness.dismiss")}
            </Button>
          </div>
        </div>
      )}
      {alerts.length > 0 && !(revision && (pending(revision) || revision.status === "ready")) && (
        <div className="flex flex-wrap gap-2">
          {alerts.some((a) => a.kind === "changed") && (
            <Button
              type="button"
              variant="secondary"
              className={SMALL}
              disabled={busy}
              onClick={() => void run(() => api.companyKnowledge.reviseLesson(token, courseId, lessonId))}
            >
              {t("knowledge.freshness.revise")}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className={SMALL}
            disabled={busy}
            title={t("knowledge.freshness.confirmHint")}
            onClick={() => void run(() => api.companyKnowledge.confirmCurrent(token, courseId, lessonId))}
          >
            {t("knowledge.freshness.confirm")}
          </Button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}
