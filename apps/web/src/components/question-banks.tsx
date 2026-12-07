"use client";

import { useCallback, useEffect, useState } from "react";
import type { QuestionBankSummary, QuizQuestion } from "@academy/contracts";
import { QuizBuilder, emptyQuestion, questionComplete } from "@/components/authoring";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { MoreText } from "@/components/more-text";
import { SummaryList, SummaryRow } from "@/components/summary-list";

/** The organisation's question banks (ADR 0050): quizzes draw questions from them for each attempt. */
export function QuestionBanksPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [banks, setBanks] = useState<QuestionBankSummary[] | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; title: string; questions: QuizQuestion[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.questionBanks.list(token).then(
      (r) => setBanks(r.banks),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function open(id: string) {
    setError(null);
    try {
      const { bank } = await api.questionBanks.get(token, id);
      setEditing({ id, title: bank.title, questions: bank.questions.length ? bank.questions : [emptyQuestion()] });
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function save() {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const body = { title: editing.title.trim(), questions: editing.questions };
      if (editing.id) await api.questionBanks.save(token, editing.id, body);
      else await api.questionBanks.create(token, body);
      setEditing(null);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(b: QuestionBankSummary) {
    if (!(await askConfirm(t("author.banks.deleteConfirm", { title: b.title })))) return;
    setError(null);
    try {
      await api.questionBanks.remove(token, b.id);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-medium">{t("author.banks.title")}</h2>
        <MoreText text={t("author.banks.intro")} className="mt-1 text-sm text-slate-500" />
      </div>
      <SummaryList empty={banks ? t("author.banks.none") : undefined}>
        {banks?.map((b) => (
          <SummaryRow
            key={b.id}
            title={b.title}
            meta={t("author.banks.count", { n: b.questionCount })}
            onOpen={() => void open(b.id)}
            actions={
              <Button variant="ghost" className="px-2 py-0.5 text-xs text-red-600" onClick={() => void remove(b)}>
                {t("author.banks.delete")}
              </Button>
            }
          />
        ))}
      </SummaryList>
      <Button variant="secondary" onClick={() => setEditing({ id: null, title: "", questions: [emptyQuestion()] })}>
        {t("author.banks.add")}
      </Button>
      {/* A bank is edited in a large window, not in the list's place. */}
      <FormDialog
        open={!!editing}
        onClose={() => setEditing(null)}
        size="xl"
        title={editing?.id ? editing.title || t("author.banks.title") : t("author.banks.add")}
        dirty={!!editing}
      >
        {editing && (
          <div className="space-y-3">
            <Field label={t("author.banks.name")}>
              <Input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </Field>
            <QuizBuilder
              questions={editing.questions}
              onChange={(questions) => setEditing({ ...editing, questions })}
            />
            <div className="flex gap-2">
              <Button
                disabled={busy || !editing.title.trim() || !editing.questions.every(questionComplete)}
                onClick={() => void save()}
              >
                {t("author.banks.save")}
              </Button>
              <Button variant="ghost" onClick={() => setEditing(null)}>
                {t("common.cancel")}
              </Button>
            </div>
            <ErrorText error={error} />
          </div>
        )}
      </FormDialog>
      {!editing && <ErrorText error={error} />}
    </Card>
  );
}
