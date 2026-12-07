"use client";
// A quiz for learners: starting timed attempts, answering, the result and what comes next.
import { useEffect, useState } from "react";
import type { PublicQuestion, PublicQuizContent, QuizAttemptResult, QuizStart } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { answered, QuestionFields } from "./question";
import { Button, Card, ErrorText } from "./ui";
import { MascotStill } from "./mascot";

/**
 * Seconds left until a deadline, ticking. `offset` is how far the server's clock is ahead of the device's at the
 * start, so a device clock that is off doesn't change the time left: the deadline is the server's (ADR 0564).
 */
function useSecondsLeft(deadline: string | null, offset: number): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline ? Math.max(0, Math.round((new Date(deadline).getTime() - now - offset) / 1000)) : null;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * A quiz. Quizzes with drawn questions, a new order per attempt or a time limit are started on
 * the server first (ADR 0050); limits and pauses come back as errors the learner can read.
 */
export function QuizRunner({
  learningObjectId,
  quiz,
  onPassed,
}: {
  learningObjectId: string;
  quiz: PublicQuizContent;
  onPassed?: () => void;
}) {
  const { session } = useAuth();
  const i18n = useI18n();
  const { t } = i18n;
  const errorText = useErrorText();
  const [started, setStarted] = useState<QuizStart | null>(null);
  const [offset, setOffset] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<QuizAttemptResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const left = useSecondsLeft(started?.deadlineAt ?? null, offset);

  const questions: PublicQuestion[] = quiz.requiresStart ? (started?.questions ?? []) : quiz.questions;
  const complete = questions.length > 0 && questions.every((q) => answered(q, answers[q.id]));

  async function start() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const fresh = await api.startQuiz(session.token, learningObjectId);
      setOffset(fresh.serverNow ? Date.parse(fresh.serverNow) - Date.now() : 0);
      setStarted(fresh);
      setAnswers({});
      setResult(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!session) return;
    setBusy(true);
    setError(null);
    // Order questions count as answered in the order shown.
    const all = Object.fromEntries(
      questions.map((q) => [q.id, answers[q.id] ?? (q.type === "order" ? q.options.map((o) => o.id) : [])]),
    );
    try {
      const r = await api.submitQuiz(session.token, learningObjectId, all, started?.sessionId);
      if (r.queued) {
        setQueued(true);
        return;
      }
      setResult(r.data);
      if (r.data.passed) onPassed?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  // A timed attempt whose time ran out counts as not passed (ADR 0499); a new one can start.
  const timeOver = !!(quiz.requiresStart && started && !result && left === 0);

  const rules = rulesOf(t, quiz);

  return (
    <Card className="space-y-6">
      {rules.length > 0 && <p className="text-sm text-slate-500">{rules.join(" · ")}</p>}
      {queued && (
        <div
          role="status"
          className="rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          {t("learn.quiz.offline")}
        </div>
      )}
      {result && resultElement(result, quiz, i18n)}
      {quiz.requiresStart && started && !result && <QuizClock started={started} left={left} />}
      {questions.map((q, i) => {
        const r = result?.results.find((x) => x.questionId === q.id);
        return (
          <QuestionFields
            key={q.id}
            index={i}
            question={q}
            selected={answers[q.id] ?? []}
            onChange={(ids) => setAnswers((a) => ({ ...a, [q.id]: ids }))}
            feedback={r && { correct: r.correct, correctOptionIds: r.correctOptionIds, explanation: r.explanation }}
            learningObjectId={learningObjectId}
          />
        );
      })}
      <ErrorText error={error} />
      <div className="flex justify-end gap-2">
        <QuizAction
          step={nextStep(quiz, started, result, timeOver)}
          busy={busy}
          canSubmit={complete && !busy && !queued && left !== 0}
          onStart={() => void start()}
          onAgain={() => (setResult(null), setAnswers({}))}
          onSubmit={() => void submit()}
        />
      </div>
    </Card>
  );
}

type Step = "none" | "start" | "startAgain" | "again" | "submit";

/** What the quiz's button does now: nothing where the rules have no attempt left (ADR 0499). */
function nextStep(
  quiz: PublicQuizContent,
  started: QuizStart | null,
  result: QuizAttemptResult | null,
  timeOver: boolean,
): Step {
  if (result?.attemptsLeft === 0) return "none";
  if (quiz.requiresStart && (result || timeOver)) return "startAgain";
  if (quiz.requiresStart && !started) return "start";
  return result ? "again" : "submit";
}

function QuizAction({
  step,
  busy,
  canSubmit,
  onStart,
  onAgain,
  onSubmit,
}: {
  step: Step;
  busy: boolean;
  canSubmit: boolean;
  onStart: () => void;
  onAgain: () => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  if (step === "none") return null;
  if (step === "start" || step === "startAgain")
    return (
      <Button onClick={onStart} disabled={busy}>
        {step === "startAgain" ? t("common.retry") : t("learn.quiz.start")}
      </Button>
    );
  if (step === "again")
    return (
      <Button variant="secondary" onClick={onAgain}>
        {t("common.retry")}
      </Button>
    );
  return (
    <Button onClick={onSubmit} disabled={!canSubmit}>
      {busy ? t("learn.quiz.submitting") : t("learn.quiz.submit")}
    </Button>
  );
}

/**
 * The time and attempts left of a started attempt, in sight while the questions scroll by (on a phone they
 * fill the screen); at 0:00 the note that the attempt counts as not passed (ADR 0499).
 */
function QuizClock({ started, left }: { started: QuizStart; left: number | null }) {
  const { t } = useI18n();
  if (left === 0)
    return (
      <p
        role="status"
        className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300"
      >
        {t("learn.quiz.timeOver")}
      </p>
    );
  return (
    <p
      className={`sticky top-0 z-10 -mx-2 rounded-lg px-3 py-2 text-sm font-medium shadow-sm backdrop-blur ${left !== null && left < 60 ? "bg-amber-50/95 text-amber-800 dark:bg-amber-950/95 dark:text-amber-200" : "bg-white/95 dark:bg-slate-900/95"}`}
      role="timer"
    >
      {[
        left !== null ? t("learn.quiz.timeLeft", { time: clock(left) }) : null,
        started.attemptsLeft !== null ? t("learn.quiz.attemptsLeft", { n: started.attemptsLeft }) : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    </p>
  );
}

/** What the result says: passed, or not and what comes next (no attempts left, the pause, another try). */
function resultText(
  result: QuizAttemptResult,
  percent: number,
  i18n: Pick<ReturnType<typeof useI18n>, "t" | "formatAt" | "dayOf" | "today">,
): string {
  const { t } = i18n;
  if (result.passed) return t("learn.quiz.passed");
  if (result.attemptsLeft === 0) return t("learn.quiz.notPassedNoAttempts", { percent });
  if (result.retryAt) {
    const today = i18n.dayOf(result.retryAt) === i18n.today();
    const time = i18n.formatAt(
      result.retryAt,
      today ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
    );
    return t("learn.quiz.notPassedWait", { percent, time });
  }
  return t("learn.quiz.notPassed", { percent });
}

/** The quiz's rules in words: its time limit, attempts and pause, where it has them. */
function rulesOf(t: ReturnType<typeof useI18n>["t"], quiz: PublicQuizContent) {
  return [
    quiz.timeLimitSeconds ? t("learn.quiz.timeLimit", { minutes: Math.round(quiz.timeLimitSeconds / 60) }) : null,
    quiz.maxAttempts ? t("learn.quiz.maxAttempts", { n: quiz.maxAttempts }) : null,
    quiz.cooldownMinutes ? t("learn.quiz.cooldown", { minutes: quiz.cooldownMinutes }) : null,
  ].filter(Boolean);
}

/** The attempt's result: the score, what it means, and the mascot cheering or encouraging. */
function resultElement(
  result: QuizAttemptResult,
  quiz: PublicQuizContent,
  i18n: Pick<ReturnType<typeof useI18n>, "t" | "formatAt" | "dayOf" | "today">,
) {
  return (
    <div
      role="status"
      className={`flex items-center gap-3 rounded-lg px-4 py-3 text-sm ${result.passed ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"}`}
    >
      {/* Cheers when passed, encourages when not: never a sad face (ADR 0368). */}
      <MascotStill slot={result.passed ? "pose.done" : "emoji.encouraging"} size={48} />
      <span>
        <strong>{Math.round(result.score * 100)}%</strong> ·{" "}
        {resultText(result, Math.round(quiz.passThreshold * 100), i18n)}
      </span>
    </div>
  );
}
