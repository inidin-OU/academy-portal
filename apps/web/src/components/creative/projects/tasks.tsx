"use client";
/** The project's tasks and the hand-ins of the open task; the page keeps the state and does the saving. */
import type {
  CreativeProject,
  CreativeProjectDetail,
  CreativeReviewSummary,
  CreativeSubmission,
  CreativeTask,
  SubmitCreativeTask,
} from "@academy/contracts";
import { Badge, Button, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { SubmissionCard, SubmissionForm } from "./submissions";

/** One card per task, with its reviewer; people who manage an open project may edit or close it. */
export function TaskGrid({
  project,
  tasks,
  manage,
  busy,
  onOpen,
  onEdit,
  onToggleClosed,
}: {
  project: CreativeProject;
  tasks: CreativeTask[];
  manage: boolean;
  busy: boolean;
  onOpen: (task: CreativeTask) => void;
  onEdit: (task: CreativeTask) => void;
  onToggleClosed: (task: CreativeTask) => void;
}) {
  const { t, dateTime } = useI18n();
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {tasks.map((task) => (
        <Card key={task.id} className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h4 className="break-words font-semibold">{task.title}</h4>
            {task.closed && <Badge>{t("creative.projects.closed")}</Badge>}
          </div>
          <p className="whitespace-pre-wrap break-words text-sm">{task.description}</p>
          <p className="text-sm text-slate-500">
            {t("creative.projects.due")}: {task.dueAt ? dateTime(task.dueAt) : t("creative.projects.noDue")}
          </p>
          <p className="text-sm">
            {t("creative.projects.reviewer")}: {task.reviewerName ?? t("creative.projects.unavailable")}
            {!task.reviewerAvailable && " · " + t("creative.projects.unavailable")}
          </p>
          <Button variant="secondary" onClick={() => onOpen(task)}>
            {t("creative.projects.openTask")}
          </Button>
          {manage && !project.archived && (
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => onEdit(task)}>
                {t("creative.projects.editTask")}
              </Button>
              <Button variant="ghost" disabled={busy || !task.reviewerId} onClick={() => onToggleClosed(task)}>
                {t(task.closed ? "creative.reopen" : "creative.projects.closeTask")}
              </Button>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

/** The hand-ins of one task: the form to hand in (for authors, while the task is open) and every hand-in. */
export function TaskSubmissions({
  task,
  data,
  author,
  busy,
  versions,
  onReview,
  refresh,
  submit,
  withdraw,
  evaluate,
}: {
  task: CreativeTask;
  data: CreativeProjectDetail;
  author: boolean;
  busy: boolean;
  versions: CreativeReviewSummary[];
  onReview: (id: string) => void;
  refresh: () => void;
  submit: (body: typeof SubmitCreativeTask._output) => Promise<void>;
  withdraw: (s: CreativeSubmission) => Promise<void>;
  evaluate: (s: CreativeSubmission, decision: "accepted" | "revise", feedback: string) => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <h3 className="font-semibold">
        {task.title} · {t("creative.projects.submissions")}
      </h3>
      {author && !task.closed && !data.project.archived && task.reviewerAvailable && (
        <SubmissionForm
          key={task.id + task.revision}
          task={task}
          versions={versions}
          disabled={busy}
          refresh={refresh}
          submit={submit}
        />
      )}
      <p className="text-xs text-slate-500">{t("creative.projects.recentHint")}</p>
      {!data.submissions.some((s) => s.taskId === task.id) && (
        <p className="text-sm text-slate-500">{t("creative.projects.noSubmissions")}</p>
      )}
      {data.submissions
        .filter((s) => s.taskId === task.id)
        .map((s) => (
          <SubmissionCard
            key={s.id + ":" + s.revision}
            submission={s}
            disabled={busy}
            author={author}
            onReview={onReview}
            withdraw={() => withdraw(s)}
            evaluate={(decision, feedback) => evaluate(s, decision, feedback)}
          />
        ))}
    </Card>
  );
}
