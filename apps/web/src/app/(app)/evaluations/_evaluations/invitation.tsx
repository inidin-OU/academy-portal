"use client";

/** One open invitation to answer: its line in the list and the window with the questions. */

import { useState } from "react";
import type { EvaluationInvitation } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useFeedback } from "@/components/admin";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { SummaryRow } from "@/components/summary-list";

/** An invitation as a line of the list; it keeps the answers being typed until they are sent. */
export function Invitation({
  invitation,
  token,
  done,
}: {
  invitation: EvaluationInvitation;
  token: string;
  done: () => Promise<void>;
}) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [answers, setAnswers] = useState<Record<string, string | number>>(
    Object.fromEntries(invitation.questions.filter((q) => q.kind === "text").map((q) => [q.id, ""])),
  );
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <>
      <SummaryRow
        title={`${invitation.campaign.targetTitle} · ${invitation.campaign.title}`}
        meta={t("evaluations.questionCount", { count: invitation.questions.length })}
        onOpen={() => setOpen(true)}
        actions={
          <Button variant="secondary" className="px-2 py-1" onClick={() => setOpen(true)}>
            {t("evaluations.answer")}
          </Button>
        }
      />
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={`${invitation.campaign.targetTitle} · ${invitation.campaign.title}`}
        intro={t("evaluations.privacy", { count: invitation.campaign.minResponses })}
      >
        {view}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            void run(async () => {
              await api.evaluations.submit(token, invitation.id, { answers });
              setOpen(false);
              await done();
            }).finally(() => setBusy(false));
          }}
        >
          <fieldset disabled={busy} className="space-y-4">
            {invitation.questions.map((q) => (
              <Field
                key={q.id}
                label={q.label}
                hint={q.kind === "text" ? t("evaluations.textHint") : t("evaluations.scaleHint")}
              >
                {q.kind === "scale" ? (
                  <Select
                    required
                    value={answers[q.id] ?? ""}
                    onChange={(e) => setAnswers({ ...answers, [q.id]: Number(e.target.value) })}
                  >
                    <option value="">{t("evaluations.choose")}</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Textarea
                    maxLength={2000}
                    value={answers[q.id] ?? ""}
                    onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  />
                )}
              </Field>
            ))}
            <Button type="submit">{t("evaluations.submit")}</Button>
          </fieldset>
        </form>
      </FormDialog>
    </>
  );
}
