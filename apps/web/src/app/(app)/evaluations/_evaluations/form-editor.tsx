"use client";

/** The window in which a form is written or revised: its title and up to 20 questions, each a scale or a text. */

import type { ReactNode } from "react";
import type { EvaluationFormView, EvaluationQuestion } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button, Field, Input, Select } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";

/** The form editor. The page keeps the title and questions and saves them; this part shows and changes them. */
export function FormEditor({
  open,
  editing,
  title,
  questions,
  busy,
  view,
  setTitle,
  setQuestions,
  changeQuestion,
  onClose,
  onSave,
}: {
  open: boolean;
  editing: EvaluationFormView | null;
  title: string;
  questions: EvaluationQuestion[];
  busy: boolean;
  view: ReactNode;
  setTitle: (title: string) => void;
  setQuestions: (questions: EvaluationQuestion[]) => void;
  changeQuestion: (i: number, patch: Partial<EvaluationQuestion>) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t } = useI18n();
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `${t("evaluations.revise")}: ${editing.title}` : t("evaluations.createForm")}
      dirty={!!title.trim()}
    >
      {view}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <Field label={t("evaluations.formTitle")}>
            <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          {questions.map((q, i) => (
            <div key={q.id} className="grid items-end gap-3 sm:grid-cols-[1fr_180px_auto]">
              <Field label={t("evaluations.question", { index: i + 1 })}>
                <Input
                  required
                  maxLength={500}
                  value={q.label}
                  onChange={(e) => changeQuestion(i, { label: e.target.value })}
                />
              </Field>
              <Field label={t("evaluations.kind")}>
                <Select
                  value={q.kind}
                  onChange={(e) => changeQuestion(i, { kind: e.target.value as EvaluationQuestion["kind"] })}
                >
                  <option value="scale">{t("evaluations.scale")}</option>
                  <option value="text">{t("evaluations.text")}</option>
                </Select>
              </Field>
              <Button
                type="button"
                variant="ghost"
                disabled={questions.length === 1}
                onClick={() => setQuestions(questions.filter((_, j) => j !== i))}
              >
                {t("evaluations.remove")}
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={questions.length >= 20}
              onClick={() => setQuestions([...questions, { id: crypto.randomUUID(), kind: "scale", label: "" }])}
            >
              {t("evaluations.add")}
            </Button>
            <Button type="submit">{editing ? t("evaluations.saveVersion") : t("evaluations.createForm")}</Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("evaluations.cancel")}
            </Button>
          </div>
        </fieldset>
      </form>
    </FormDialog>
  );
}
