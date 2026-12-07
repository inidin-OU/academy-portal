"use client";

import { useCallback, useEffect, useState } from "react";
import type { AssignmentContent, SubmissionView } from "@academy/contracts";
import { SubmissionResult } from "@/components/assignments";
import { FormDialog } from "@/components/form-dialog";
import { SummaryList, SummaryRow } from "@/components/summary-list";
import { Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Decision = "pass" | "fail" | "return";

/**
 * Submissions waiting to be graded, for the course's trainers and administrators: one line each;
 * a click opens the submission in a window with the rubric, the feedback and the three decisions
 * (no forms opening inside a list).
 */
export function GradingQueue({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [items, setItems] = useState<SubmissionView[] | null>(null);
  const [open, setOpen] = useState<SubmissionView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.assignments.queue(token).then(
      (r) => setItems(r.submissions),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  if (!items?.length && !error) return null;
  return (
    <Card className="space-y-3">
      <h2 className="font-medium">{t("author.grading.title")}</h2>
      <SummaryList>
        {items?.map((s) => (
          <SummaryRow
            key={s.id}
            title={
              <>
                {s.learner?.name} · {s.item?.title}
              </>
            }
            meta={`${s.item?.courseTitle ?? ""} · ${dateTime(s.submittedAt)}`}
            onOpen={() => setOpen(s)}
          />
        ))}
      </SummaryList>
      <ErrorText error={open ? null : error} />
      {open && (
        <GradeDialog
          token={token}
          submission={open}
          onClose={() => setOpen(null)}
          onGraded={() => {
            setOpen(null);
            load();
          }}
        />
      )}
    </Card>
  );
}

/** One submission: what was handed in, points per criterion, feedback, then pass, fail or hand back. */
function GradeDialog({
  token,
  submission: s,
  onClose,
  onGraded,
}: {
  token: string;
  submission: SubmissionView;
  onClose: () => void;
  onGraded: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [rubric, setRubric] = useState<AssignmentContent["rubric"]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const courseId = s.item?.courseId;
    if (!courseId) return;
    let live = true;
    api.getCourse(token, courseId).then(
      ({ course }) => {
        const lo = course.modules.flatMap((m) => m.learningObjects).find((x) => x.id === s.learningObjectId);
        if (live) setRubric((lo?.content as unknown as AssignmentContent | undefined)?.rubric ?? []);
      },
      () => live && setRubric([]),
    );
    return () => {
      live = false;
    };
  }, [token, s]);

  async function grade(decision: Decision) {
    setError(null);
    setBusy(true);
    try {
      await api.assignments.grade(token, s.id, { decision, rubricScores: scores, feedback });
      onGraded();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      testId="grade-submission"
      title={
        <>
          {s.learner?.name} · {s.item?.title}
        </>
      }
      intro={s.item?.courseTitle}
      error={error}
      busy={busy}
      dirty={feedback.trim() !== "" || Object.keys(scores).length > 0}
      footer={
        <>
          <span className="flex-1" />
          <Button variant="ghost" disabled={busy} onClick={() => void grade("return")}>
            {t("author.grading.return")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void grade("fail")}>
            {t("author.grading.fail")}
          </Button>
          <Button disabled={busy} onClick={() => void grade("pass")}>
            {t("author.grading.pass")}
          </Button>
        </>
      }
    >
      <SubmissionResult s={s} rubric={[]} />
      {rubric.map((c) => (
        <label key={c.id} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">{c.criterion}</span>
          <Input
            type="number"
            min={0}
            max={c.maxPoints}
            className="w-20"
            value={scores[c.id] ?? ""}
            onChange={(e) =>
              setScores({ ...scores, [c.id]: Math.min(c.maxPoints, Math.max(0, Number(e.target.value) || 0)) })
            }
          />
          <span className="text-xs text-slate-500">/ {c.maxPoints}</span>
        </label>
      ))}
      <Field label={t("author.grading.feedback")}>
        <Textarea rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
