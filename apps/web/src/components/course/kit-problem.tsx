"use client";

import { useState } from "react";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Field, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * "Report problem" for one's own material kit: a button, the text is written in a window (no
 * forms in the page). `onReport` returns an error text to keep it open.
 */
export function KitProblemButton({
  disabled,
  onReport,
}: {
  disabled: boolean;
  onReport: (problem: string) => Promise<string | null>;
}) {
  const { t } = useI18n();
  const dialog = useDialog();
  const [problem, setProblem] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="ghost"
        disabled={disabled}
        onClick={() => {
          setError(null);
          dialog.show();
        }}
      >
        {t("creative.kits.report")}
      </Button>
      <FormDialog
        {...dialog.props}
        testId="kit-problem-dialog"
        size="sm"
        title={t("creative.kits.report")}
        submitLabel={t("creative.kits.report")}
        submitDisabled={!problem.trim()}
        error={error}
        dirty={problem.trim() !== ""}
        onSubmit={async () => {
          const failed = await onReport(problem);
          if (failed) {
            setError(failed);
            return false;
          }
          setProblem("");
        }}
      >
        <Field label={t("creative.kits.problem")}>
          <Textarea maxLength={2000} rows={4} value={problem} onChange={(e) => setProblem(e.target.value)} />
        </Field>
      </FormDialog>
    </>
  );
}
