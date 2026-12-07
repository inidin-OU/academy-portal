"use client";

import { useState } from "react";
import type { DiagnosticStep } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { MascotStill } from "@/components/mascot";
import { QuestionFields } from "@/components/question";
import { Badge, Button, Card } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

function Result({ step }: { step: DiagnosticStep }) {
  const { t } = useI18n();
  const label = {
    known: t("course.placement.known"),
    learning: t("course.placement.toLearn"),
    skipped: t("course.placement.toLearn"),
  };
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 font-medium">
        <MascotStill slot="pose.done" size={40} />
        {t("course.placement.doneTitle")}
      </p>
      <ul className="space-y-1 text-sm" data-testid="placement">
        {step.placement.map((p) => (
          <li key={p.skillKey} className="flex items-center justify-between gap-3">
            <span className="min-w-0 break-words">{p.name}</span>
            <Badge tone={p.result === "known" ? "green" : "slate"}>{label[p.result]}</Badge>
          </li>
        ))}
      </ul>
      <p className="text-sm text-slate-500">{t("course.placement.updated")}</p>
    </div>
  );
}

/**
 * Placement test: one question per skill, foundations first; a miss skips what builds on it. On the
 * course page one line with a button; the questions run in a window (no forms in the
 * page), and the result stays there to look at again.
 */
export function DiagnosticRunner({ courseId, onDone }: { courseId: string; onDone?: () => void }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [step, setStep] = useState<DiagnosticStep | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<{ step: DiagnosticStep }>) {
    setBusy(true);
    setError(null);
    try {
      const { step } = await fn();
      setStep(step);
      setSelected([]);
      if (step.done) onDone?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!session) return null;
  const token = session.token;
  function start() {
    dialog.show();
    // A finished check shows its result again; an unfinished one goes on where it was.
    if (!step) void run(() => api.startDiagnostic(token, courseId));
  }
  const question = step && !step.done ? step.question : null;
  const footer =
    step && question ? (
      <>
        <span className="flex-1 text-sm text-slate-500">
          {t("course.placement.step", {
            current: step.progress.answered + 1,
            total: step.progress.answered + step.progress.remaining,
          })}
        </span>
        <Button
          type="button"
          disabled={busy || selected.length === 0}
          onClick={() => run(() => api.answerDiagnostic(token, step.sessionId, selected))}
        >
          {t("common.next")}
        </Button>
      </>
    ) : (
      <>
        <span className="flex-1" />
        <Button type="button" variant="secondary" onClick={dialog.hide}>
          {t("common.close")}
        </Button>
      </>
    );
  return (
    <>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">{step?.done ? t("course.placement.doneTitle") : t("course.placement.title")}</h2>
          <p className="text-sm text-slate-500">
            {step?.done ? t("course.placement.updated") : t("course.placement.hint")}
          </p>
        </div>
        <Button variant="secondary" onClick={start}>
          {step?.done ? t("course.placement.result") : t("course.placement.start")}
        </Button>
      </Card>
      <FormDialog
        {...dialog.props}
        testId="placement-dialog"
        title={t("course.placement.label")}
        error={error}
        dirty={Boolean(question) && selected.length > 0}
        footer={footer}
      >
        {!step && <p className="text-sm text-slate-500">{busy ? t("common.loading") : null}</p>}
        {step?.done && <Result step={step} />}
        {question && (
          <>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{question.skillName}</p>
            <QuestionFields question={question} selected={selected} onChange={setSelected} />
          </>
        )}
      </FormDialog>
    </>
  );
}
