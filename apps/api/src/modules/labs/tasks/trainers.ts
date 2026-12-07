/**
 * The trainer's side of a class's lab tasks: listing, setting, changing and archiving them, and the
 * overview of every learner's copy and submission. Only who teaches the class gets past `assertTeaches`.
 */
import type { FastifyInstance } from "fastify";
import { LabTaskContent, type LabTaskOverviewRow } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { memberZoneSql } from "../../../time/recipient.js";
import { notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import type { LabTaskContext } from "./context.js";
import {
  IdParams,
  assertTeaches,
  latestSubmissions,
  loadTask,
  taskEnvironment,
  taskSelect,
  toSubmission,
  toTask,
  type TaskRow,
} from "./shared.js";
import { dueLine, fill, postToThread, wordsOf } from "./thread.js";

/** The class's lab tasks, for who teaches it. */
export function registerClassTasks(app: FastifyInstance, ctx: LabTaskContext): void {
  const { sql, teaching } = ctx;
  app.get("/v1/classes/:id/lab-tasks", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const tasks = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await assertTeaches(tx, id, req.user.sub, "class");
      return tx<TaskRow[]>`
        ${taskSelect(tx)} where t.class_id = ${id} and t.archived_at is null order by t.due_at nulls last, t.created_at
      `;
    });
    return { tasks: tasks.map(toTask) };
  });
}

/** Setting a task: each learner of the class hears of it in their own thread. */
export function registerTaskCreate(app: FastifyInstance, ctx: LabTaskContext): void {
  const { sql, config, keyring, tell, teaching } = ctx;
  app.post("/v1/classes/:id/lab-tasks", teaching, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(LabTaskContent, req.body);
    const user = req.user;
    const { task, threads } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [cls] = await tx<{ id: string }[]>`select id from classes where id = ${id} and archived_at is null`;
      if (!cls) throw notFound("class");
      await assertTeaches(tx, id, user.sub, "class");
      const env = await taskEnvironment(tx, user.tid, body.environmentId);
      const [row] = await tx<{ id: string }[]>`
        insert into lab_class_tasks (tenant_id, class_id, title, instructions, language, starter, tests, io_tests, timeout_ms, review, due_at, created_by, environment_version_id)
        values (${user.tid}, ${id}, ${body.title}, ${body.instructions}, ${env?.language ?? body.language}, ${tx.json(body.starter)}, ${body.tests},
          ${tx.json(body.ioTests as never)}, ${body.timeoutMs}, ${body.review}, ${body.dueAt}, ${user.sub}, ${env?.versionId ?? null})
        returning id
      `;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "lab_task.created",
        target: row!.id,
        details: { classId: id },
      });
      const learners = await tx<{ id: string; locale: string | null; zone: string }[]>`
        select u.id, u.locale, ${memberZoneSql(tx, tx`u.id`)} as zone from class_members m join users u on u.id = m.user_id
        where m.class_id = ${id} and m.role = 'learner' and u.erased_at is null and u.suspended_at is null
      `;
      const link = `${config.webUrl}/lab/tasks/${row!.id}`;
      const threads: string[] = [];
      for (const learner of learners) {
        const words = wordsOf(learner.locale);
        const lines = [
          fill(words.set, { title: body.title }),
          ...dueLine(words.due, body.dueAt, learner.locale, learner.zone),
          link,
        ];
        threads.push(
          await postToThread(tx, keyring, {
            tenantId: user.tid,
            taskId: row!.id,
            title: body.title,
            learnerId: learner.id,
            locale: learner.locale,
            authorId: user.sub,
            body: lines.join("\n"),
          }),
        );
      }
      return { task: await loadTask(tx, row!.id), threads };
    });
    tell(user.tid, user.sub, threads);
    return reply.status(201).send({ task: toTask(task) });
  });
}

/** Changing and archiving a task, and the overview of its learners. */
export function registerTaskEdits(app: FastifyInstance, ctx: LabTaskContext): void {
  const { sql, teaching } = ctx;
  app.put("/v1/lab-tasks/:id", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(LabTaskContent, req.body);
    const task = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const before = await loadTask(tx, id);
      await assertTeaches(tx, before.classId, req.user.sub, "lab task");
      // The same environment keeps its pinned version; another one (or a new version of it) is pinned now.
      const env =
        body.environmentId && body.environmentId === before.environmentId
          ? { versionId: before.environmentVersionId!, language: before.language }
          : await taskEnvironment(tx, req.user.tid, body.environmentId);
      // Copies learners already made keep their files and environment; a changed start only reaches new copies.
      await tx`
        update lab_class_tasks set title = ${body.title}, instructions = ${body.instructions}, language = ${env?.language ?? body.language},
          starter = ${tx.json(body.starter)}, tests = ${body.tests}, io_tests = ${tx.json(body.ioTests as never)},
          timeout_ms = ${body.timeoutMs}, review = ${body.review}, due_at = ${body.dueAt}, environment_version_id = ${env?.versionId ?? null}, updated_at = now()
        where id = ${id}
      `;
      return loadTask(tx, id);
    });
    return { task: toTask(task) };
  });

  app.delete("/v1/lab-tasks/:id", teaching, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const task = await loadTask(tx, id);
      await assertTeaches(tx, task.classId, req.user.sub, "lab task");
      await tx`update lab_class_tasks set archived_at = now() where id = ${id}`;
      await audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action: "lab_task.archived", target: id });
    });
    return reply.status(204).send();
  });

  /** Every learner of the class with their copy and latest submission. */
  app.get("/v1/lab-tasks/:id/overview", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const task = await loadTask(tx, id);
      await assertTeaches(tx, task.classId, req.user.sub, "lab task");
      const learners = await tx<{ userId: string; name: string; projectId: string | null; workedAt: Date | null }[]>`
        select u.id as user_id, u.name, p.id as project_id, p.updated_at as worked_at
        from class_members m join users u on u.id = m.user_id
        left join lab_projects p on p.task_id = ${id} and p.owner_id = u.id
        where m.class_id = ${task.classId} and m.role = 'learner' and u.erased_at is null
        order by u.name
      `;
      const latest = await latestSubmissions(tx, id);
      const rows: LabTaskOverviewRow[] = learners.map((l) => {
        const s = latest.get(l.userId);
        return {
          userId: l.userId,
          name: l.name,
          projectId: l.projectId,
          workedAt: l.workedAt?.toISOString() ?? null,
          submission: s ? toSubmission(s) : null,
        };
      });
      return { task: toTask(task), rows };
    });
  });
}
