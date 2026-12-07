/**
 * The learner's side of lab tasks: their tasks, their own copy of one, and handing it in. Members of
 * the task's class get past `classRole`; only learners may hand in.
 */
import type { FastifyInstance } from "fastify";
import { labStarterFiles, type LabSubmissionStatus } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { requireUnrestricted } from "../../../policy/person-rights.js";
import { enqueueRun, labGate } from "../routes.js";
import { loadProject, programOf, saveVersion, toProject, userActor } from "../projects.js";
import type { LabTaskContext } from "./context.js";
import {
  IdParams,
  classRole,
  hasTests,
  latestSubmissions,
  learnerView,
  loadTask,
  submissionSelect,
  taskSelect,
  toSubmission,
  type SubmissionRow,
  type TaskRow,
} from "./shared.js";

/** The class's tasks, one task with the learner's submissions, and the learner's own copy of it. */
export function registerLearnerTasks(app: FastifyInstance, ctx: LabTaskContext): void {
  const { sql, authed } = ctx;
  app.get("/v1/me/classes/:id/lab-tasks", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const tasks = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!(await classRole(tx, id, user.sub))) throw notFound("class");
      const rows = await tx<(TaskRow & { projectId: string | null })[]>`
        select x.*, p.id as project_id from (${taskSelect(tx)} where t.class_id = ${id} and t.archived_at is null) x
        left join lab_projects p on p.task_id = x.id and p.owner_id = ${user.sub}
        order by x.due_at nulls last, x.created_at
      `;
      return Promise.all(
        rows.map(async (t) =>
          learnerView(t, t.projectId, (await latestSubmissions(tx, t.id, user.sub)).get(user.sub) ?? null),
        ),
      );
    });
    return { tasks };
  });

  app.get("/v1/lab-tasks/:id/mine", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const task = await loadTask(tx, id);
      if (!(await classRole(tx, task.classId, user.sub))) throw notFound("lab task");
      const [p] = await tx<
        { id: string }[]
      >`select id from lab_projects where task_id = ${id} and owner_id = ${user.sub}`;
      const submissions = await tx<
        SubmissionRow[]
      >`${submissionSelect(tx)} where s.task_id = ${id} and s.user_id = ${user.sub} order by s.attempt desc`;
      return {
        task: learnerView(task, p?.id ?? null, submissions[0] ?? null),
        submissions: submissions.map(toSubmission),
      };
    });
  });

  /** The learner's own copy of the task, made from the task's files the first time. */
  app.post("/v1/lab-tasks/:id/project", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const project = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const task = await loadTask(tx, id);
      if (!(await classRole(tx, task.classId, user.sub))) throw notFound("lab task");
      const files = Object.keys(task.starter).length ? task.starter : labStarterFiles(task.language);
      // In a lab environment the copy runs in a session of the task's pinned version (ADR 0198).
      const [made] = await tx<{ id: string }[]>`
        insert into lab_projects (tenant_id, owner_id, title, language, files, task_id, environment_version_id)
        values (${user.tid}, ${user.sub}, ${task.title}, ${task.language}, ${tx.json(files)}, ${id}, ${task.environmentVersionId})
        on conflict (task_id, owner_id) where task_id is not null do nothing
        returning id
      `;
      const projectId =
        made?.id ??
        (await tx<{ id: string }[]>`select id from lab_projects where task_id = ${id} and owner_id = ${user.sub}`)[0]!
          .id;
      return loadProject(tx, userActor(user), projectId, true);
    });
    return { project: toProject(project) };
  });
}

/** Handing in: the sandbox gate and the run queue apply as for any lab run. */
export function registerSubmissions(app: FastifyInstance, ctx: LabTaskContext): void {
  const { sql, config, sandbox, onQueued, authed } = ctx;
  /** Hands in the copy as it is now: a version of it is kept, and the tests (if any) run on it. */
  app.post("/v1/lab-tasks/:id/submissions", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    // Course work is processing of the person's data: not while they restrict it (ADR 0297).
    await requireUnrestricted(sql, req.user, "coursework");
    const user = req.user;
    const gate = await labGate(config, sandbox, sql);
    let queued = false;
    const submission = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const task = await loadTask(tx, id);
      if ((await classRole(tx, task.classId, user.sub)) !== "learner") throw notFound("lab task");
      const [own] = await tx<
        { id: string }[]
      >`select id from lab_projects where task_id = ${id} and owner_id = ${user.sub}`;
      if (!own) throw new HttpError(409, "lab_task_no_project", "open the task and work on it before handing it in");
      await tx`select pg_advisory_xact_lock(hashtext('lab-task:' || ${id} || ':' || ${user.sub}))`;
      const [last] = await tx<{ attempt: number; status: LabSubmissionStatus }[]>`
        select attempt, status from lab_task_submissions where task_id = ${id} and user_id = ${user.sub} order by attempt desc limit 1
      `;
      if (last?.status === "submitted")
        throw new HttpError(409, "lab_submission_open", "your last submission hasn't been decided yet");
      if (last?.status === "passed") throw new HttpError(409, "lab_task_passed", "you have passed this task");
      const project = (await loadProject(tx, userActor(user), own.id, true)).row;
      const attempt = (last?.attempt ?? 0) + 1;
      const version = await saveVersion(tx, userActor(user), project, `#${attempt}`);
      let runId: string | null = null;
      if (hasTests(task)) {
        const run = await enqueueRun(tx, user, gate, {
          ...programOf(project.language, project.files),
          projectId: project.id,
          taskId: id,
          mode: "submit",
        });
        runId = run.id;
        queued = true;
      }
      const [row] = await tx<{ id: string }[]>`
        insert into lab_task_submissions (tenant_id, task_id, user_id, project_id, version_id, attempt, run_id)
        values (${user.tid}, ${id}, ${user.sub}, ${project.id}, ${version.id}, ${attempt}, ${runId})
        returning id
      `;
      const [s] = await tx<SubmissionRow[]>`${submissionSelect(tx)} where s.id = ${row!.id}`;
      return s!;
    });
    if (queued) onQueued();
    return reply.status(201).send({ submission: toSubmission(submission) });
  });
}
