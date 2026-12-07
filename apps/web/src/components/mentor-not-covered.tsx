"use client";

import type { MentorScope } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/**
 * The note under an answer that found nothing (ADR 0212), worded for the area asked about: course
 * material offers to plan a learning path; the organisation's knowledge (and its drafts, ADR 0540)
 * says nothing was found in its sources; any other or missing area gets a neutral note without an offer.
 */
export function MentorNotCovered({ scope, onPlan }: { scope?: MentorScope; onPlan: () => void }) {
  const { t } = useI18n();
  const text =
    scope === "courses"
      ? t("mentor.notFound")
      : scope === "knowledge"
        ? t("mentor.notFoundKnowledge")
        : t("mentor.notFoundOther");
  return (
    <p
      className="mt-1 flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-400"
      data-testid="mentor-not-covered"
      data-scope={scope ?? "none"}
    >
      {text}
      {scope === "courses" && (
        <button
          type="button"
          className="underline hover:no-underline"
          onClick={onPlan}
          data-testid="mentor-plan-course"
        >
          {t("mentor.scope.plan")}
        </button>
      )}
    </p>
  );
}
