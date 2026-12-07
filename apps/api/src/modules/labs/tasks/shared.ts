/**
 * The lab tasks' rows, queries, views and access checks: shared by the trainer and learner route parts,
 * so none of them imports back from tasks.ts.
 */
import { z } from "zod";
import type {
  LabFiles,
  LabIoTest,
  LabProjectLanguage,
  LabRun,
  LabSubmissionStatus,
  LabTask,
  LabTaskReview,
  LabTaskSubmission,
  LearnerLabTask,
  LabSubmissionComment,
} from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { notFound } from "../../../errors.js";
import { countTests } from "../../catalog/content.js";
import { teachesClass } from "../class-teachers.js";

/** The `:id` of every lab task route. */
export const IdParams = z.object({ id: z.uuid() });

/** A lab task as `taskSelect` reads it, with its class, counts and pinned environment. */
export interface TaskRow {
  id: string;
  classId: string;
  className: string;
  title: string;
  instructions: string;
  language: LabProjectLanguage;
  starter: LabFiles;
  tests: string;
  ioTests: LabIoTest[];
  timeoutMs: number;
  review: LabTaskReview;
  dueAt: Date | null;
  createdAt: Date;
  learners: number;
  submitted: number;
  decided: number;
  environmentVersionId: string | null;
  environmentId: string | null;
  environmentTitle: string | null;
  environmentVersion: number | null;
}

/** A submission as `submissionSelect` reads it, with its files, test run and comments. */
export interface SubmissionRow {
  id: string;
  taskId: string;
  userId: string;
  userName: string;
  attempt: number;
  status: LabSubmissionStatus;
  autoScore: number | null;
  autoPassed: boolean | null;
  feedback: string;
  gradedByName: string | null;
  gradedAt: Date | null;
  submittedAt: Date;
  files: LabFiles | null;
  runStatus: LabRun["status"] | null;
  comments: LabSubmissionComment[];
  runResult: { tests?: LabTaskSubmission["tests"] } | null;
}

/** The select behind every `TaskRow`; callers add the where clause. */
export const taskSelect = (tx: Tx) => tx`
  select t.*, c.name as class_name,
    (select count(*)::int from class_members m join users u on u.id = m.user_id
      where m.class_id = t.class_id and m.role = 'learner' and u.erased_at is null) as learners,
    (select count(distinct s.user_id)::int from lab_task_submissions s where s.task_id = t.id) as submitted,
    (select count(distinct s.user_id)::int from lab_task_submissions s where s.task_id = t.id and s.status in ('passed', 'failed')) as decided,
    ev.environment_id, e.title as environment_title, ev.version as environment_version
  from lab_class_tasks t join classes c on c.id = t.class_id
  left join lab_environment_versions ev on ev.id = t.environment_version_id
  left join lab_environments e on e.id = ev.environment_id
`;

/**
 * The version a task pins of an environment (ADR 0198): the organisation's own or a platform
 * template, its latest version; the task's language is the environment's.
 */
export async function taskEnvironment(
  tx: Tx,
  tenantId: string,
  environmentId: string | null,
): Promise<{ versionId: string; language: LabProjectLanguage } | null> {
  if (!environmentId) return null;
  const [env] = await tx<{ versionId: string; language: LabProjectLanguage }[]>`
    select v.id as version_id, v.resolution->'devcontainer'->'customizations'->'academy'->>'language' as language
    from lab_environments e join lab_environment_versions v on v.environment_id = e.id
    where e.id = ${environmentId} and (e.tenant_id = ${tenantId} or (e.tenant_id is null and e.template))
    order by v.version desc limit 1
  `;
  if (!env) throw notFound("lab environment");
  return env;
}

/** The select behind every `SubmissionRow`; callers add the where clause. */
export const submissionSelect = (tx: Tx) => tx`
  select s.id, s.task_id, s.user_id, u.name as user_name, s.attempt, s.status, s.auto_score, s.auto_passed, s.feedback,
    g.name as graded_by_name, s.graded_at, s.submitted_at, v.files, r.status as run_status, r.result as run_result,
    (select coalesce(json_agg(json_build_object('id', c.id, 'file', c.file, 'line', c.line, 'body', c.body,
        'authorName', coalesce(cu.name, ''), 'createdAt', c.created_at) order by c.file, c.line, c.created_at), '[]')
      from lab_submission_comments c left join users cu on cu.id = c.author_id where c.submission_id = s.id) as comments
  from lab_task_submissions s
  join users u on u.id = s.user_id
  left join users g on g.id = s.graded_by
  left join lab_project_versions v on v.id = s.version_id
  left join lab_runs r on r.id = s.run_id
`;

/** A task as trainers see it. */
export const toTask = (t: TaskRow): LabTask => ({
  id: t.id,
  classId: t.classId,
  title: t.title,
  instructions: t.instructions,
  language: t.language,
  starter: t.starter,
  tests: t.tests,
  ioTests: t.ioTests,
  timeoutMs: t.timeoutMs,
  review: t.review,
  dueAt: t.dueAt?.toISOString() ?? null,
  createdAt: t.createdAt.toISOString(),
  learners: t.learners,
  submitted: t.submitted,
  decided: t.decided,
  environment: t.environmentId
    ? { environmentId: t.environmentId, title: t.environmentTitle ?? "", version: t.environmentVersion ?? 1 }
    : null,
});

/** A submission as both trainers and the learner see it. */
export const toSubmission = (s: SubmissionRow): LabTaskSubmission => ({
  id: s.id,
  taskId: s.taskId,
  userId: s.userId,
  userName: s.userName,
  attempt: s.attempt,
  status: s.status,
  autoScore: s.autoScore,
  autoPassed: s.autoPassed,
  tests: s.runResult?.tests ?? [],
  testsRunning: s.runStatus === "queued" || s.runStatus === "running",
  feedback: s.feedback,
  gradedByName: s.gradedByName,
  gradedAt: s.gradedAt?.toISOString() ?? null,
  submittedAt: s.submittedAt.toISOString(),
  files: s.files,
  comments: s.comments,
});

/** Whether handing the task in runs tests: web tasks never do. */
export const hasTests = (t: { language: LabProjectLanguage; tests: string; ioTests: LabIoTest[] }) =>
  t.language !== "web" && (t.tests.trim() !== "" || t.ioTests.length > 0);

/** A task that is not archived, or not found. */
export async function loadTask(tx: Tx, id: string): Promise<TaskRow> {
  const [task] = await tx<TaskRow[]>`${taskSelect(tx)} where t.id = ${id} and t.archived_at is null`;
  if (!task) throw notFound("lab task");
  return task;
}

/** The person's place in the task's class: learners work on it, teachers of the class may look at it. */
export async function classRole(tx: Tx, classId: string, userId: string): Promise<"learner" | "teacher" | null> {
  const [m] = await tx<{ role: "learner" | "teacher" }[]>`
    select m.role from class_members m join classes c on c.id = m.class_id
    where m.class_id = ${classId} and m.user_id = ${userId} and c.archived_at is null
  `;
  return m?.role ?? null;
}

/** Only who teaches the class manages its lab tasks (class-teachers.ts). */
export async function assertTeaches(
  tx: Tx,
  classId: string,
  userId: string,
  what: "class" | "lab task" | "submission",
): Promise<void> {
  if (!(await teachesClass(tx, classId, userId))) throw notFound(what);
}

/** A task as the learner sees it, with their copy and latest submission. */
export function learnerView(t: TaskRow, projectId: string | null, latest: SubmissionRow | null): LearnerLabTask {
  const done = latest && (latest.status === "submitted" || latest.status === "passed");
  return {
    id: t.id,
    classId: t.classId,
    className: t.className,
    title: t.title,
    instructions: t.instructions,
    language: t.language,
    testCount: t.language === "web" ? 0 : countTests(t.language, t.tests) + t.ioTests.length,
    timeoutMs: t.timeoutMs,
    review: t.review,
    dueAt: t.dueAt?.toISOString() ?? null,
    overdue: !!t.dueAt && t.dueAt.getTime() < Date.now() && !done,
    projectId,
    submission: latest ? toSubmission(latest) : null,
  };
}

/** The latest submission per person of a task. */
export async function latestSubmissions(tx: Tx, taskId: string, userId?: string): Promise<Map<string, SubmissionRow>> {
  const rows = await tx<SubmissionRow[]>`
    ${submissionSelect(tx)}
    where s.task_id = ${taskId} ${userId ? tx`and s.user_id = ${userId}` : tx``}
      and s.attempt = (select max(attempt) from lab_task_submissions x where x.task_id = s.task_id and x.user_id = s.user_id)
  `;
  return new Map(rows.map((r) => [r.userId, r]));
}
