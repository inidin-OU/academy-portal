"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LabProject, LabTaskSubmission, LearnerLabTask } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Markdown } from "@/components/markdown";
import { projectLanguageName } from "@/components/lab/names";
import { ProjectEditor, type ProjectEditorHandle } from "@/components/lab/project-editor";
import { SubmissionSummary } from "@/components/lab/submission";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";

/** A coding task of a class, as the learner works on it: their own copy, handing it in, the outcome. */
export default function LabTaskPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [task, setTask] = useState<LearnerLabTask | null>(null);
  const [submissions, setSubmissions] = useState<LabTaskSubmission[]>([]);
  const [project, setProject] = useState<LabProject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editor = useRef<ProjectEditorHandle | null>(null);
  const onReady = useCallback((handle: ProjectEditorHandle) => {
    editor.current = handle;
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    const r = await api.labTasks(session.token).mine(id);
    setTask(r.task);
    setSubmissions(r.submissions);
  }, [session, id]);

  useEffect(() => {
    if (!session) return;
    Promise.all([
      load(),
      api
        .labTasks(session.token)
        .project(id)
        .then((r) => setProject(r.project)),
    ]).catch((e) => setError(errorText(e)));
  }, [session, id, load, errorText]);

  // While the tests of the latest submission run, its outcome is fetched every few seconds.
  const running = submissions[0]?.testsRunning;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load().catch(() => {}), 2500);
    return () => clearInterval(timer);
  }, [running, load]);

  async function submit() {
    if (!session || !(await askConfirm(t("lab.submitConfirm")))) return;
    setBusy(true);
    setError(null);
    try {
      await editor.current?.flush();
      await api.labTasks(session.token).submit(id);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!session || !task)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const latest = submissions[0];
  const canSubmit = !latest || latest.status === "failed" || latest.status === "returned";
  return (
    <div className="space-y-4">
      <div>
        <Link href={`/my-classes/${task.classId}`} className="text-sm text-slate-500 hover:text-brand-600">
          ← {task.className}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight break-words">{task.title}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <Badge>{projectLanguageName(task.language, t)}</Badge>
          {task.dueAt && (
            <span className={task.overdue ? "font-medium text-red-600" : ""}>
              {t("lab.due", { date: dateTime(task.dueAt) })}
            </span>
          )}
          <span>{t(`lab.review.${task.review}`)}</span>
          {task.testCount > 0 && <span>{t("learn.lab.hiddenChecks", { count: task.testCount })}</span>}
        </p>
      </div>
      {task.instructions && (
        <Card>
          <Markdown className="min-w-0 break-words text-slate-700 dark:text-slate-300">{task.instructions}</Markdown>
        </Card>
      )}
      <ErrorText error={error} />
      {project && <ProjectEditor token={session.token} initial={project} onReady={onReady} />}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t("lab.submissions")}</h2>
          <Button type="button" disabled={busy || !canSubmit || !project} onClick={submit}>
            {latest ? t("lab.submitAgain") : t("lab.submit")}
          </Button>
        </div>
        {latest && !canSubmit && (
          <p className="text-sm text-slate-500">
            {latest.status === "passed" ? t("lab.passedNote") : t("lab.waitingNote")}
          </p>
        )}
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-500">{t("lab.noSubmissions")}</p>
        ) : (
          <ul className="space-y-4">
            {submissions.map((s) => (
              <li key={s.id}>
                <SubmissionSummary submission={s} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
