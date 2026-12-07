"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { LabProjectLanguage, LabTask, LabTaskOverviewRow, LabTaskSubmission } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { FormDialog } from "@/components/form-dialog";
import { LabModelLog } from "./model-log";
import { Button, ErrorText, Field, Input, Select, Textarea } from "../ui";
import { LineComments, SubmissionStatus, SubmissionSummary } from "./submission";
import { LabWorkbench } from "./workbench";

/** A comment on one line of one file of the submission. */
function CommentForm({
  token,
  submission,
  onAdded,
  onError,
}: {
  token: string;
  submission: LabTaskSubmission;
  onAdded: (s: LabTaskSubmission) => void;
  onError: (message: string | null) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const names = Object.keys(submission.files ?? {});
  const [file, setFile] = useState(names[0] ?? "");
  const [line, setLine] = useState("1");
  const [comment, setComment] = useState("");
  if (names.length === 0) return null;
  async function add(e: FormEvent) {
    e.preventDefault();
    onError(null);
    try {
      const body = { file, line: Math.max(1, Math.round(Number(line) || 1)), body: comment };
      onAdded((await api.labTasks(token).comment(submission.id, body)).submission);
      setComment("");
    } catch (err) {
      onError(errorText(err));
    }
  }
  return (
    <form onSubmit={add} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("lab.comments.file")}>
          <Select value={file} onChange={(e) => setFile(e.target.value)}>
            {names.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("lab.comments.line")}>
          <Input type="number" min={1} value={line} onChange={(e) => setLine(e.target.value)} className="w-24" />
        </Field>
      </div>
      <Field label={t("lab.comments.text")}>
        <Textarea rows={2} required maxLength={5000} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={!comment.trim()}>
          {t("lab.comments.add")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Reviewing one submission, in a window above the task list (no forms inside the
 * table): the files, line comments, feedback and the decision. Deciding closes it.
 */
function SubmissionReviewDialog({
  token,
  language,
  submission: initial,
  projectId,
  onClose,
  onGraded,
}: {
  token: string;
  language: LabProjectLanguage;
  submission: LabTaskSubmission;
  /** The learner's copy, for its AI log (ADR 0550). */
  projectId: string | null;
  onClose: () => void;
  onGraded: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [submission, setSubmission] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(initial.feedback);

  async function removeComment(id: string) {
    try {
      await api.labTasks(token).removeComment(id);
      setSubmission({ ...submission, comments: submission.comments.filter((c) => c.id !== id) });
    } catch (err) {
      setError(errorText(err));
    }
  }
  async function decide(decision: "pass" | "fail" | "return") {
    setBusy(true);
    setError(null);
    try {
      await api.labTasks(token).grade(submission.id, { decision, feedback });
      onGraded();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormDialog
      open
      size="xl"
      onClose={onClose}
      title={t("lab.tasks.submissionOf", { name: submission.userName })}
      error={error}
      busy={busy}
      dirty={feedback !== initial.feedback}
      footer={
        <>
          <Link href={`/lab/tasks/${submission.taskId}`} className="text-xs text-slate-500 hover:text-brand-600">
            {t("lab.tasks.openAsLearner")}
          </Link>
          <span className="flex-1" />
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void decide("return")}>
            {t("lab.tasks.return")}
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void decide("fail")}>
            {t("lab.tasks.fail")}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void decide("pass")}>
            {t("lab.tasks.pass")}
          </Button>
        </>
      }
    >
      <SubmissionSummary submission={{ ...submission, feedback: "", comments: [] }} />
      {submission.files && (
        <LabWorkbench language={language} files={submission.files} readOnly editorClassName="h-72" />
      )}
      {projectId && <LabModelLog token={token} projectId={projectId} />}
      {submission.comments.length > 0 && (
        <LineComments comments={submission.comments} onRemove={(id) => void removeComment(id)} />
      )}
      <CommentForm token={token} submission={submission} onAdded={setSubmission} onError={setError} />
      <Field label={t("lab.tasks.feedback")}>
        <Textarea rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function OverviewRow({ row, onView }: { row: LabTaskOverviewRow; onView: () => void }) {
  const { t, relative } = useI18n();
  return (
    <tr>
      <td className="py-1.5 pr-3 break-words">{row.name}</td>
      <td className="py-1.5 pr-3">
        {row.submission ? (
          <SubmissionStatus status={row.submission.status} />
        ) : (
          <span className="text-xs text-slate-500">
            {row.projectId ? t("lab.tasks.working") : t("lab.tasks.notStarted")}
          </span>
        )}
      </td>
      <td className="py-1.5 pr-3 text-xs text-slate-500">
        {row.submission?.testsRunning
          ? "…"
          : row.submission?.autoScore != null
            ? `${Math.round(row.submission.autoScore * 100)} %`
            : "–"}
      </td>
      <td className="py-1.5 pr-3 text-xs text-slate-500">{row.workedAt ? relative(row.workedAt) : "–"}</td>
      <td className="py-1.5 text-right">
        {row.submission && (
          <Button type="button" variant="ghost" className="text-xs" onClick={onView}>
            {t("lab.tasks.view")}
          </Button>
        )}
      </td>
    </tr>
  );
}

/** Who of the class worked on a task and handed in; "View" opens a submission's review window. */
export function TaskOverview({ token, taskId, onGraded }: { token: string; taskId: string; onGraded: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const tasks = useMemo(() => api.labTasks(token), [token]);
  const [data, setData] = useState<{ task: LabTask; rows: LabTaskOverviewRow[] } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () => tasks.overview(taskId).then(setData, (e) => setError(errorText(e))),
    [tasks, taskId, errorText],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (!data)
    return error ? <ErrorText error={error} /> : <p className="mt-3 text-sm text-slate-500">{t("common.loading")}</p>;
  const shown = data.rows.find((r) => r.userId === viewing);
  return (
    <div className="mt-3 space-y-3">
      <ErrorText error={error} />
      {data.rows.length === 0 ? (
        <p className="text-sm text-slate-500">{t("lab.tasks.noLearners")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1 pr-3 font-medium">{t("lab.tasks.learner")}</th>
                <th className="py-1 pr-3 font-medium">{t("lab.tasks.state")}</th>
                <th className="py-1 pr-3 font-medium">{t("lab.tasks.tests")}</th>
                <th className="py-1 pr-3 font-medium">{t("lab.tasks.worked")}</th>
                <th className="py-1 font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.rows.map((row) => (
                <OverviewRow key={row.userId} row={row} onView={() => setViewing(row.userId)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown?.submission && (
        <SubmissionReviewDialog
          key={shown.submission.id}
          token={token}
          language={data.task.language}
          submission={shown.submission}
          projectId={shown.projectId}
          onClose={() => setViewing(null)}
          onGraded={() => {
            void load();
            onGraded();
          }}
        />
      )}
    </div>
  );
}
