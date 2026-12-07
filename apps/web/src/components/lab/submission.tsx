"use client";

import type { LabSubmissionComment, LabSubmissionStatus, LabTaskSubmission } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge } from "../ui";

const TONE: Record<LabSubmissionStatus, "slate" | "green" | "amber" | "brand"> = {
  submitted: "brand",
  passed: "green",
  failed: "amber",
  returned: "slate",
};

export function SubmissionStatus({ status }: { status: LabSubmissionStatus }) {
  const { t } = useI18n();
  return <Badge tone={TONE[status]}>{t(`lab.status.${status}`)}</Badge>;
}

/** A submission's state, the tests' outcome and the trainer's feedback. */
export function SubmissionSummary({ submission }: { submission: LabTaskSubmission }) {
  const { t, dateTime, number } = useI18n();
  const passed = submission.tests.filter((x) => x.passed).length;
  return (
    <div className="space-y-2 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <SubmissionStatus status={submission.status} />
        <span className="text-slate-500">
          {t("lab.attempt", { attempt: submission.attempt, date: dateTime(submission.submittedAt) })}
        </span>
      </p>
      {submission.testsRunning && <p className="text-slate-500">{t("lab.testsRunning")}</p>}
      {!submission.testsRunning && submission.tests.length > 0 && (
        <div>
          <p className="font-medium">
            {t("lab.testsResult", { passed: number(passed), total: number(submission.tests.length) })}
          </p>
          <ul className="mt-1 space-y-0.5">
            {submission.tests.map((test, i) => (
              <li key={`${test.name}-${i}`} className="flex gap-2">
                <span aria-hidden className={test.passed ? "text-emerald-600" : "text-red-600"}>
                  {test.passed ? "✓" : "✗"}
                </span>
                <span className="min-w-0 break-words">
                  {test.name}
                  {!test.passed && test.message && <span className="text-slate-500"> · {test.message}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {submission.comments.length > 0 && <LineComments comments={submission.comments} />}
      {submission.feedback && (
        <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
          <p className="text-xs font-medium text-slate-500">
            {t("lab.feedbackBy", { name: submission.gradedByName ?? "" })}
          </p>
          <p className="mt-1 break-words whitespace-pre-line">{submission.feedback}</p>
        </div>
      )}
    </div>
  );
}

/** The trainer's comments on lines of the handed-in files, by file and line (ADR 0107). */
export function LineComments({
  comments,
  onRemove,
}: {
  comments: LabSubmissionComment[];
  onRemove?: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-slate-500">{t("lab.comments.title")}</p>
      <ul className="space-y-1.5">
        {comments.map((c) => (
          <li key={c.id} className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">
            <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="font-mono">{t("lab.comments.at", { file: c.file, line: c.line })}</span>
              <span>
                {c.authorName}
                {onRemove && (
                  <button type="button" className="ml-2 text-red-600 hover:underline" onClick={() => onRemove(c.id)}>
                    {t("lab.comments.remove")}
                  </button>
                )}
              </span>
            </p>
            <p className="mt-1 break-words whitespace-pre-line">{c.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
