/**
 * The trainer's decisions on submissions: grading one, and comments on lines of the handed-in files.
 * Only who teaches the task's class gets past `assertTeaches`.
 */
import type { FastifyInstance } from "fastify";
import { AddLabCommentRequest, GradeLabSubmissionRequest } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { personRestrictedError, restricts } from "../../../policy/person-rights.js";
import { audit } from "../../../compliance/audit.js";
import { deliverNotification, recordNotification } from "../../notifications/notify.js";
import type { LabTaskContext } from "./context.js";
import { IdParams, assertTeaches, submissionSelect, toSubmission, type SubmissionRow } from "./shared.js";
import { fill, postToThread, wordsOf } from "./thread.js";

/** Grading a submission: the learner hears of it in their thread and their notifications. */
export function registerGrading(app: FastifyInstance, ctx: LabTaskContext): void {
  const { sql, config, keyring, hub, mailer, tell, teaching } = ctx;
  app.post("/v1/lab-submissions/:id/grade", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GradeLabSubmissionRequest, req.body);
    const user = req.user;
    const { submission, thread, notice } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      // Grading is processing of the learner's course work: not while they restrict it (ADR 0297).
      const [author] = await tx<{ userId: string; classId: string }[]>`
        select s.user_id, t.class_id from lab_task_submissions s join lab_class_tasks t on t.id = s.task_id where s.id = ${id}`;
      if (!author) throw notFound("submission");
      await assertTeaches(tx, author.classId, user.sub, "submission");
      if (await restricts(tx, author.userId, "coursework")) throw personRestrictedError("coursework");
      const status = body.decision === "pass" ? "passed" : body.decision === "fail" ? "failed" : "returned";
      const [row] = await tx<{ id: string }[]>`
        update lab_task_submissions set status = ${status}, feedback = ${body.feedback}, graded_by = ${user.sub}, graded_at = now()
        where id = ${id} and status <> 'returned'
        returning id
      `;
      if (!row) throw notFound("submission");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "lab_submission.graded",
        target: id,
        details: { decision: body.decision },
      });
      const [s] = await tx<SubmissionRow[]>`${submissionSelect(tx)} where s.id = ${id}`;
      const [about] = await tx<{ title: string; locale: string | null }[]>`
        select t.title, u.locale from lab_class_tasks t, users u where t.id = ${s!.taskId} and u.id = ${s!.userId}
      `;
      const words = wordsOf(about!.locale);
      const lines = [
        fill(words[status], { title: about!.title }),
        ...(body.feedback.trim() ? ["", words.feedback, body.feedback.trim()] : []),
        "",
        `${config.webUrl}/lab/tasks/${s!.taskId}`,
      ];
      const thread = await postToThread(tx, keyring, {
        tenantId: user.tid,
        taskId: s!.taskId,
        title: about!.title,
        learnerId: s!.userId,
        locale: about!.locale,
        authorId: user.sub,
        body: lines.join("\n"),
      });
      // An entry in the learner's own notifications too; the email goes with the thread (ADR 0425).
      const notice = await recordNotification(tx, {
        tenantId: user.tid,
        userId: s!.userId,
        kind: "lab_submission_graded",
        data: { verdict: status, title: about!.title, courseTitle: null, path: `/lab/tasks/${s!.taskId}` },
      });
      return { submission: s!, thread, notice };
    });
    tell(user.tid, user.sub, [thread]);
    void deliverNotification({ sql, hub, mailer, config, log: app.log }, notice).catch((err: unknown) =>
      app.log.error({ err }, "lab grading notification failed"),
    );
    return { submission: toSubmission(submission) };
  });
}

/** Comments on lines of a submission's files, and taking one's own back. */
export function registerComments(app: FastifyInstance, ctx: LabTaskContext): void {
  const { sql, teaching } = ctx;
  /** A trainer's comment on a line of a handed-in file; the learner sees it with the submission. */
  app.post("/v1/lab-submissions/:id/comments", teaching, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(AddLabCommentRequest, req.body);
    const user = req.user;
    const submission = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [s] = await tx<SubmissionRow[]>`${submissionSelect(tx)} where s.id = ${id}`;
      if (!s) throw notFound("submission");
      const [task] = await tx<{ classId: string }[]>`select class_id from lab_class_tasks where id = ${s.taskId}`;
      await assertTeaches(tx, task!.classId, user.sub, "submission");
      if (!s.files || s.files[body.file] === undefined)
        throw new HttpError(400, "lab_comment_file", "that file isn't part of the submission");
      await tx`
        insert into lab_submission_comments (tenant_id, submission_id, file, line, body, author_id)
        values (${user.tid}, ${id}, ${body.file}, ${body.line}, ${body.body}, ${user.sub})
      `;
      const [after] = await tx<SubmissionRow[]>`${submissionSelect(tx)} where s.id = ${id}`;
      return after!;
    });
    return reply.status(201).send({ submission: toSubmission(submission) });
  });

  app.delete("/v1/lab-submission-comments/:id", teaching, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [gone] = await tx<
        { id: string }[]
      >`delete from lab_submission_comments where id = ${id} and author_id = ${req.user.sub} returning id`;
      if (!gone) throw notFound("comment");
    });
    return reply.status(204).send();
  });
}
