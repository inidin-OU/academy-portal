"use client";

import { useState } from "react";
import type { PracticeSet, QuestionResult } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { QuestionFields } from "@/components/question";
import { Badge, Button, Card } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Generates practice questions aimed at the learner's weak spots in a course, and grades them. On
 * the course page one line with a button; the questions are answered in a window.
 */
export function PracticeRunner({ courseId }: { courseId: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [practice, setPractice] = useState<PracticeSet | null>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [results, setResults] = useState<{ score: number; results: QuestionResult[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    if (!session) return;
    setBusy(true);
    setError(null);
    setResults(null);
    setAnswers({});
    try {
      setPractice((await api.generatePractice(session.token, courseId, 3)).practice);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    if (!session || !practice) return;
    setError(null);
    try {
      setResults(await api.answerPractice(session.token, practice.id, answers));
    } catch (e) {
      setError(errorText(e));
    }
  }

  function open() {
    dialog.show();
    // Open questions go on where they were; finished ones make room for new ones.
    if (!practice || results) void generate();
  }

  const footer = (
    <>
      <Button type="button" variant="ghost" onClick={() => void generate()} disabled={busy}>
        {busy ? t("course.practice.creating") : t("course.practice.again")}
      </Button>
      <span className="flex-1" />
      {results && (
        <span className="text-sm font-medium">
          {t("course.practice.score", { percent: Math.round(results.score * 100) })}
        </span>
      )}
      {practice && !results && (
        <Button
          type="button"
          onClick={() => void check()}
          disabled={busy || practice.questions.some((q) => !answers[q.id]?.length)}
        >
          {t("course.practice.check")}
        </Button>
      )}
    </>
  );

  return (
    <>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">{t("course.practice.title")}</h2>
          <p className="text-sm text-slate-500">{t("course.practice.hint")}</p>
        </div>
        <Button variant="secondary" onClick={open}>
          {t("course.practice.start")}
        </Button>
      </Card>
      <FormDialog
        {...dialog.props}
        testId="practice-dialog"
        size="lg"
        title={t("course.practice.title")}
        intro={t("course.practice.hint")}
        error={error}
        dirty={!results && Object.keys(answers).length > 0}
        footer={footer}
      >
        {busy && <p className="text-sm text-slate-500">{t("course.practice.creating")}</p>}
        {practice && !busy && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500">{t("course.practice.focus")}</span>
              {practice.focus.map((f) => (
                <Badge key={f} tone="brand">
                  {f}
                </Badge>
              ))}
            </div>
            {practice.questions.map((q, i) => {
              const r = results?.results.find((x) => x.questionId === q.id);
              return (
                <QuestionFields
                  key={q.id}
                  index={i}
                  question={q}
                  selected={answers[q.id] ?? []}
                  onChange={(ids) => setAnswers((a) => ({ ...a, [q.id]: ids }))}
                  feedback={
                    r && { correct: r.correct, correctOptionIds: r.correctOptionIds, explanation: r.explanation }
                  }
                  readAloud
                />
              );
            })}
          </div>
        )}
      </FormDialog>
    </>
  );
}
