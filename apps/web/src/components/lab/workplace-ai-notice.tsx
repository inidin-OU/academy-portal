"use client";

import { useI18n } from "@/lib/i18n";

/**
 * What a learner is told about the AI of a workplace lab (ADR 0550, system card `workplace_agent`): what the
 * agent is, whose AI answers, what is kept and who reads it, and that only the scenario's made-up data belongs in it.
 */
export function WorkplaceAiNotice() {
  const { t } = useI18n();
  return (
    <p
      className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs break-words text-slate-700 dark:border-sky-900 dark:bg-sky-950/40 dark:text-slate-300"
      data-testid="lab-ai-notice"
    >
      <strong className="font-semibold">{t("lab.aiNotice.title")}:</strong> {t("lab.aiNotice.text")}
    </p>
  );
}
