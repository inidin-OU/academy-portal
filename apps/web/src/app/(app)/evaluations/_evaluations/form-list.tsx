"use client";

/** The forms tab: the organisation's evaluation forms, a new one, and revising one into its next version. */

import type { EvaluationFormView } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button, Card } from "@/components/ui";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { Explain } from "@/components/steps";

/** The list of forms. The page keeps the editor's state; this part only asks it to open. */
export function FormList({
  forms,
  busy,
  onCreate,
  onRevise,
}: {
  forms: EvaluationFormView[];
  busy: boolean;
  onCreate: () => void;
  onRevise: (form: EvaluationFormView) => void;
}) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Explain text={t("evaluations.versionHint")} className="max-w-2xl" />
        <Button onClick={onCreate}>{t("evaluations.createForm")}</Button>
      </div>
      <SummaryList empty={t("evaluations.noForms")} label={t("evaluations.forms")}>
        {forms.map((form) => (
          <SummaryRow
            key={form.id}
            title={form.title}
            meta={t("evaluations.version", { version: form.version })}
            actions={
              form.canEdit && (
                <Button disabled={busy} variant="secondary" className="px-2 py-1" onClick={() => onRevise(form)}>
                  {t("evaluations.revise")}
                </Button>
              )
            }
          />
        ))}
      </SummaryList>
    </Card>
  );
}
