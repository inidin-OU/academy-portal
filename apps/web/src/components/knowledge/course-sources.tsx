"use client";

import { useEffect, useState } from "react";
import type { CourseSourceView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Where the lessons of a course drafted from knowledge came from, by lesson (empty for other courses). */
export function useCourseSources(
  token: string | null,
  courseId: string,
  enabled: boolean,
  version = 0,
): Map<string, CourseSourceView["documents"]> {
  const [lessons, setLessons] = useState<Map<string, CourseSourceView["documents"]>>(new Map());
  useEffect(() => {
    if (!token || !enabled) return;
    let live = true;
    api.companyKnowledge.courseSources(token, courseId).then(
      (r) => live && setLessons(new Map(r.lessons.map((l) => [l.learningObjectId, l.documents]))),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [token, courseId, enabled, version]);
  return lessons;
}

/** The notice on a draft made by AI: to be checked against its sources before it is published. */
export function AiDraftNotice() {
  const { t } = useI18n();
  return (
    <p
      className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      data-testid="ai-draft-notice"
    >
      {t("knowledge.courseSources.notice")}
    </p>
  );
}

/** A lesson's source documents, with a link to the original and whether it changed since. */
export function LessonSources({ documents }: { documents: CourseSourceView["documents"] }) {
  const { t } = useI18n();
  return (
    <p className="mt-1 text-xs text-slate-500">
      {t("knowledge.courseSources.label")}{" "}
      {documents.map((d, i) => (
        <span key={`${d.id ?? d.title}-${i}`}>
          {i > 0 && ", "}
          {d.link && /^https?:\/\//.test(d.link) ? (
            <a className="text-brand-600 hover:underline" href={d.link} target="_blank" rel="noopener noreferrer">
              {d.title}
            </a>
          ) : (
            d.title
          )}
          {d.gone
            ? ` (${t("knowledge.courseSources.gone")})`
            : d.changed
              ? ` (${t("knowledge.courseSources.changed")})`
              : ""}
        </span>
      ))}
    </p>
  );
}
