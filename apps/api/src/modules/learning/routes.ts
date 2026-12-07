/** The learning routes: quiz attempts, checkpoints, progress, starting a course over, and the learning record. */
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  AnswerCheckpoint,
  QuizContent,
  SubmitQuizAttempt,
  UpdateProgress,
  VideoContent,
  gradeQuestion,
  isPracticeQuestion,
  quizNeedsStart,
  toPublicQuestion,
  type QuizAttemptResult,
  type QuizStart,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requireUnrestricted } from "../../policy/person-rights.js";
import { requireAdultForCourses } from "../../policy/learner.js";
import { appendEvent } from "../../events/outbox.js";
import { can, type Claims } from "../../auth/plugin.js";
import * as catalog from "../catalog/repo.js";
import { activityId, recordStatement } from "./xapi.js";
import { idempotency } from "../../http/idempotency.js";
import { closeRecords } from "../teams/records.js";
import { progressRoutes } from "./progress.js";
import {
  checkAttemptRules,
  claimSession,
  closeSession,
  lockQuiz,
  nextTry,
  refuseStartOverInOpenTraining,
  serverNow,
  startSession,
} from "./exam.js";

const IdParams = z.object({ id: z.uuid() });
const CheckpointParams = z.object({ id: z.uuid(), checkpointId: z.string().min(1).max(64) });

/** Loads a learning object the caller may study: published course, or any course for authors. */
export async function studyable(tx: Tx, user: Claims, id: string) {
  const ctx = await catalog.learningObjectContext(tx, id, user.sub);
  if (!ctx || (!ctx.accessible && !can(user, "teach"))) throw notFound("learning object");
  return ctx;
}

/**
 * Marks a learning object completed for a user, once. The first completion
 * records an xAPI statement and emits `lo.completed`.
 */
export async function complete(
  tx: Tx,
  user: Claims,
  ctx: Awaited<ReturnType<typeof studyable>>,
  positionMs?: number,
  /** The course version the completion was earned with: a quiz attempt's start (ADR 0564). */
  courseVersionId?: string | null,
): Promise<void> {
  // Two locks, always in this order: the course's version lock, then the progress row. The insert
  // below takes the version lock in its trigger (version_lo_progress → course_version_now), and a
  // completion holding the row first waited on one that held the version lock and waited on the row
  // (one learner's overlapping passing lab grades). Held from here, a second completion of the
  // same object waits for the first to commit and sees it, so it is recorded once.
  // A lesson of another course learned through a link takes that course's lock too (its progress trigger does):
  // both in one order, so two completions across linking courses can't wait on each other (ADR 0559).
  for (const courseId of [ctx.courseId, sourceOf(ctx)].filter((c): c is string => !!c).sort())
    await tx`select pg_advisory_xact_lock(hashtext('course_version:' || ${courseId}::uuid))`;
  await rememberLink(tx, user, ctx);
  const [previous] = await tx<{ status: string }[]>`
    select status from lo_progress where user_id = ${user.sub} and learning_object_id = ${ctx.learningObject.id} for update
  `;
  await tx`
    insert into lo_progress (tenant_id, user_id, learning_object_id, status, position_ms, completed_at, course_version_id)
    values (${user.tid}, ${user.sub}, ${ctx.learningObject.id}, 'completed', ${positionMs ?? 0}, now(), ${courseVersionId ?? null})
    on conflict (user_id, learning_object_id) do update set
      status = 'completed',
      completed_at = coalesce(lo_progress.completed_at, now()),
      -- A first completion takes the version it was earned with; without one the trigger takes today's (ADR 0564).
      course_version_id = case when lo_progress.status = 'completed' then lo_progress.course_version_id
        else excluded.course_version_id end,
      position_ms = coalesce(${positionMs ?? null}::int, lo_progress.position_ms),
      updated_at = now()
  `;
  await chooseWayByLearning(tx, user, ctx.learningObject.id);
  if (previous?.status === "completed") return;
  // A required training is done once the whole course is: this one, and those that link the lesson (ADR 0559).
  for (const courseId of await withLinking(tx, user.sub, ctx.learningObject.id, ctx.courseId))
    await closeRecords(tx, user.sub, courseId);
  await recordStatement(tx, {
    tenantId: user.tid,
    user: { id: user.sub, name: user.name },
    verb: "completed",
    object: {
      id: activityId.learningObject(ctx.learningObject.id),
      name: ctx.learningObject.title,
      type: ctx.learningObject.type,
    },
    courseId: ctx.courseId,
    result: { completion: true },
  });
  await appendEvent(
    tx,
    user.tid,
    "lo.completed",
    { learningObjectId: ctx.learningObject.id, courseId: ctx.courseId, userId: user.sub },
    `learning-objects/${ctx.learningObject.id}`,
  );
}

/** The course a lesson comes from when it is learned through another course that links it (ADR 0559). */
const sourceOf = (ctx: object): string | undefined =>
  "sourceCourseId" in ctx && typeof ctx.sourceCourseId === "string" ? ctx.sourceCourseId : undefined;

/** Notes that a person learned a lesson of another course through the course that links it (ADR 0559). */
async function rememberLink(tx: Tx, user: Claims, ctx: { courseId: string; learningObject: { id: string } }) {
  if (!sourceOf(ctx)) return;
  await tx`
    insert into linked_lesson_progress (tenant_id, user_id, learning_object_id, course_id)
    values (${user.tid}, ${user.sub}, ${ctx.learningObject.id}, ${ctx.courseId})
    on conflict do nothing`;
}

/** The course a lesson was learned in, and every other course of the person's that links it (ADR 0559). */
async function withLinking(tx: Tx, userId: string, lessonId: string, courseId: string): Promise<string[]> {
  const rows = await tx<
    { courseId: string }[]
  >`select distinct course_id from linked_lesson_courses(${lessonId}, ${userId})`;
  return [courseId, ...rows.map((r) => r.courseId).filter((c) => c !== courseId)];
}

/**
 * Learning in a way of a choice point chooses it (ADR 0559), as long as the point still has room: who starts a
 * way has picked it. A full point leaves the choice to the person; what they complete there counts anyway.
 */
async function chooseWayByLearning(tx: Tx, user: Claims, learningObjectId: string): Promise<void> {
  await tx`
    insert into course_branch_choices (tenant_id, user_id, module_id)
    select ${user.tid}, ${user.sub}, m.id
    from course_modules m
    join course_branch_points b on b.id = m.branch_point_id and b.kind = 'choice'
    -- The way the lesson is in, or a way that links its course (ADR 0559 addendum).
    where (m.id = (select module_id from learning_objects where id = ${learningObjectId})
           or m.id in (select way_id from linked_lesson_courses(${learningObjectId}, ${user.sub})))
      and (select count(*) from course_branch_choices c join course_modules w on w.id = c.module_id
           where c.user_id = ${user.sub} and w.branch_point_id = b.id)
        < least(coalesce(b.min_count, 1),
                (select count(*) from course_modules w where w.branch_point_id = b.id and branch_visible(w.id, ${user.sub})))
    on conflict (user_id, module_id) do nothing
  `;
}

/** The route options: signed-in people, and writes an offline client may replay. */
function learningOptions(app: FastifyInstance, sql: Sql) {
  const authed = { preHandler: [app.authenticate] };
  // Writes an offline client may replay after reconnecting.
  const idem = idempotency(sql);
  const replayable = { preHandler: [app.authenticate, idem.preHandler], onSend: idem.onSend };
  return { authed, replayable };
}

/** What the parts of the learning routes share: the database and the route options, built once. */
type LearningContext = { sql: Sql } & ReturnType<typeof learningOptions>;

/** A learner's work on a course: quiz attempts, checkpoints, progress, starting over, and the learning record. */
export async function learningRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const ctx: LearningContext = { sql, ...learningOptions(app, sql) };
  registerAttempts(app, ctx);
  registerProgress(app, ctx);

  await progressRoutes(app, { sql });

  registerStartOver(app, ctx);
}

/** Quiz attempts: answering a quiz, and starting an attempt on the server. */
function registerAttempts(app: FastifyInstance, { sql, authed, replayable }: LearningContext) {
  app.post("/v1/learning-objects/:id/attempts", replayable, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    // Course work is processing of the person's data: not while they restrict it (ADR 0297).
    await requireUnrestricted(sql, req.user, "coursework");
    // Free learners say they are 18 or older before working on a course (ADR 0304).
    await requireAdultForCourses(sql, req.user);
    const body = parseBody(SubmitQuizAttempt, req.body);
    const user = req.user;
    const result = await withTenant(sql, { tenantId: user.tid }, async (tx): Promise<QuizAttemptResult> => {
      const ctx = await studyable(tx, user, id);
      if (ctx.learningObject.type !== "quiz")
        throw new HttpError(400, "not_quiz", "this learning object is not a quiz");
      const quiz = QuizContent.parse(ctx.learningObject.content);
      // One person's attempts at a quiz one after the other: limits can't be passed by answering twice at once (ADR 0564).
      await lockQuiz(tx, user.sub, id);
      // Limits and the pause apply to every attempt; a started attempt brings its own questions (ADR 0050).
      const before = await checkAttemptRules(tx, user.sub, ctx, quiz);
      // A started attempt stays one also when the quiz no longer needs a start: graded by what it started with.
      const session =
        body.sessionId || quizNeedsStart(quiz) ? await claimSession(tx, user.sub, ctx, body.sessionId) : null;
      const asked = session ? session.questions : quiz.questions;
      const results = asked.map((q) => ({
        questionId: q.id,
        correct: gradeQuestion(q, body.answers[q.id]),
        correctOptionIds: q.correctOptionIds,
        explanation: q.explanation,
      }));
      // Practice (speaking, repeating, role play) is feedback, not part of the score (ADR 0204).
      const graded = results.filter((_, i) => !isPracticeQuestion(asked[i]!));
      const score = graded.length ? graded.filter((r) => r.correct).length / graded.length : 1;
      // A started attempt is graded by the rules and recorded with the course version of its start (ADR 0564).
      const passed = score >= (session?.rules?.passThreshold ?? quiz.passThreshold);
      const version = session?.courseVersionId ?? null;
      const [attempt] = await tx<{ id: string }[]>`
        insert into quiz_attempts (tenant_id, user_id, learning_object_id, kind, answers, score, passed, course_version_id)
        values (${user.tid}, ${user.sub}, ${id}, 'quiz', ${tx.json(body.answers as postgres.JSONValue)}, ${score}, ${passed}, ${version})
        returning id
      `;
      if (session) await closeSession(tx, session.id, attempt!.id);
      await recordStatement(tx, {
        tenantId: user.tid,
        user: { id: user.sub, name: user.name },
        verb: passed ? "passed" : "failed",
        object: { id: activityId.learningObject(id), name: ctx.learningObject.title, type: "quiz" },
        courseId: ctx.courseId,
        result: { score: { scaled: score }, success: passed },
      });
      await appendEvent(
        tx,
        user.tid,
        "assessment.scored",
        {
          learningObjectId: id,
          userId: user.sub,
          kind: "quiz",
          score,
          passed,
          skillTags: ctx.learningObject.skillTags,
        },
        `learning-objects/${id}`,
      );
      if (passed) await complete(tx, user, ctx, undefined, version);
      return { attemptId: attempt!.id, score, passed, results, ...nextTry(before, passed, quiz) };
    });
    return reply.status(201).send(result);
  });

  /** Starts an attempt on the server (drawn questions, order, deadline), or continues the running one. */
  app.post("/v1/learning-objects/:id/attempts/start", authed, async (req): Promise<QuizStart> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await requireAdultForCourses(sql, user);
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      if (ctx.learningObject.type !== "quiz")
        throw new HttpError(400, "not_quiz", "this learning object is not a quiz");
      const quiz = QuizContent.parse(ctx.learningObject.content);
      // Only a quiz that draws, shuffles or has a time limit is started; others are answered straight away (ADR 0564).
      if (!quizNeedsStart(quiz))
        throw new HttpError(400, "quiz_start_not_needed", "this quiz is answered without a start");
      // Two starts at once draw once (ADR 0564).
      await lockQuiz(tx, user.sub, id);
      const attemptsLeft = await checkAttemptRules(tx, user.sub, ctx, quiz);
      const session = await startSession(tx, user.tid, user.sub, ctx, quiz);
      return {
        sessionId: session.id,
        questions: session.questions.map(toPublicQuestion),
        deadlineAt: session.deadlineAt?.toISOString() ?? null,
        attemptsLeft,
        serverNow: await serverNow(tx),
      };
    });
  });
}

/** Answering a video's checkpoint, and saving progress on a learning object. */
function registerProgress(app: FastifyInstance, { sql, replayable }: LearningContext) {
  app.post("/v1/learning-objects/:id/checkpoints/:checkpointId/answer", replayable, async (req) => {
    const { id, checkpointId } = CheckpointParams.parse(req.params);
    const body = parseBody(AnswerCheckpoint, req.body);
    const user = req.user;
    await requireAdultForCourses(sql, user);
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      const checkpoint = VideoContent.safeParse(ctx.learningObject.content).data?.checkpoints.find(
        (c) => c.id === checkpointId,
      );
      if (ctx.learningObject.type !== "video" || !checkpoint) throw notFound("checkpoint");
      const correct = gradeQuestion(checkpoint.question, body.optionIds);
      await tx`
        insert into quiz_attempts (tenant_id, user_id, learning_object_id, kind, checkpoint_id, answers, score, passed)
        values (${user.tid}, ${user.sub}, ${id}, 'checkpoint', ${checkpointId},
                ${tx.json({ [checkpoint.question.id]: body.optionIds })}, ${correct ? 1 : 0}, ${correct})
      `;
      await recordStatement(tx, {
        tenantId: user.tid,
        user: { id: user.sub, name: user.name },
        verb: "answered",
        object: {
          id: activityId.checkpoint(id, checkpointId),
          name: checkpoint.question.prompt.slice(0, 120),
          type: "checkpoint",
        },
        courseId: ctx.courseId,
        result: { success: correct, response: body.optionIds.join("[,]") },
      });
      await appendEvent(
        tx,
        user.tid,
        "assessment.scored",
        {
          learningObjectId: id,
          userId: user.sub,
          kind: "checkpoint",
          score: correct ? 1 : 0,
          passed: correct,
          skillTags: ctx.learningObject.skillTags,
        },
        `learning-objects/${id}`,
      );
      return {
        correct,
        correctOptionIds: checkpoint.question.correctOptionIds,
        explanation: checkpoint.question.explanation,
      };
    });
  });

  app.put("/v1/learning-objects/:id/progress", replayable, async (req) => {
    const { id } = IdParams.parse(req.params);
    // Course work is processing of the person's data: not while they restrict it (ADR 0297).
    await requireUnrestricted(sql, req.user, "coursework");
    await requireAdultForCourses(sql, req.user);
    const body = parseBody(UpdateProgress, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      // Quizzes complete by being passed, not by the client saying so.
      if (ctx.learningObject.type === "session")
        throw new HttpError(400, "session_completion", "attendance must be confirmed by the instructor");
      if (body.completed && ctx.learningObject.type === "quiz") {
        throw new HttpError(400, "quiz_completion", "quizzes are completed by passing an attempt");
      }
      if (body.completed && ctx.learningObject.type === "policy") {
        throw new HttpError(400, "policy_completion", "policies are completed by confirming them");
      }
      if (body.completed && ctx.learningObject.type === "assignment") {
        throw new HttpError(400, "assignment_completion", "assignments are completed by passing the grading");
      }
      if (body.completed && ctx.learningObject.type === "scorm") {
        throw new HttpError(400, "scorm_completion", "SCORM packages are completed by reporting completed or passed");
      }
      if (body.completed && ctx.learningObject.type === "external")
        throw new HttpError(400, "standard_completion", "external learning content reports its own result");
      if (body.completed && ctx.learningObject.type === "lab") {
        throw new HttpError(400, "lab_completion", "labs are completed by passing the tests");
      }
      if (body.completed) return complete(tx, user, ctx, body.positionMs);
      await chooseWayByLearning(tx, user, id);
      await rememberLink(tx, user, ctx);
      await tx`
        insert into lo_progress (tenant_id, user_id, learning_object_id, position_ms)
        values (${user.tid}, ${user.sub}, ${id}, ${body.positionMs ?? 0})
        on conflict (user_id, learning_object_id) do update set
          position_ms = coalesce(${body.positionMs ?? null}::int, lo_progress.position_ms), updated_at = now()
      `;
    });
    return { ok: true };
  });
}

/** Trainers starting a course over, and reading the learning record store. */
function registerStartOver(app: FastifyInstance, { sql, authed }: LearningContext) {
  /**
   * Trainers trying a course as a learner (before publishing, or again later) start over: their own
   * progress, quiz and lab attempts, watching, practice and placement in this course are removed.
   * The activity record (xAPI) keeps what happened.
   */
  app.delete("/v1/courses/:id/my-progress", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    if (!can(user, "teach")) throw new HttpError(403, "forbidden", "only trainers can reset a course they are testing");
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const course = await catalog.getCourse(tx, id);
      if (!course) throw notFound("course");
      // Not in their own open required training: starting over would give back its exam attempts (ADR 0564).
      await refuseStartOverInOpenTraining(tx, user.sub, id);
      // The course's own lessons: a linked course's lessons and their progress stay as they are (ADR 0559).
      const linked = new Set(
        (course.branchPoints ?? []).flatMap((p) =>
          p.ways.filter((w) => w.linked).flatMap((w) => w.learningObjects.map((lo) => lo.id)),
        ),
      );
      const los = catalog
        .allLearningObjects(course)
        .map((lo) => lo.id)
        .filter((lo) => !linked.has(lo));
      if (los.length) {
        await tx`delete from lo_progress where user_id = ${user.sub} and learning_object_id in ${tx(los)}`;
        await tx`delete from quiz_attempts where user_id = ${user.sub} and learning_object_id in ${tx(los)}`;
        await tx`delete from quiz_sessions where user_id = ${user.sub} and learning_object_id in ${tx(los)}`;
        await tx`delete from video_watch where user_id = ${user.sub} and learning_object_id in ${tx(los)}`;
        await tx`delete from lab_runs where user_id = ${user.sub} and learning_object_id in ${tx(los)}`;
      }
      await tx`delete from practice_sets where user_id = ${user.sub} and course_id = ${id}`;
      await tx`delete from diagnostic_sessions where user_id = ${user.sub} and course_id = ${id}`;
      await tx`delete from learner_notes where user_id = ${user.sub} and course_id = ${id}`;
      await tx`delete from course_ratings where user_id = ${user.sub} and course_id = ${id}`;
      await tx`
        delete from course_branch_choices where user_id = ${user.sub}
          and module_id in (select id from course_modules where course_id = ${id})`;
    });
    return { ok: true };
  });

  const StatementsQuery = z.object({
    activity: z.string().max(300).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  });

  /** Read access to the learning record store: admins see the tenant, everyone else their own statements. */
  app.get("/v1/xapi/statements", authed, async (req) => {
    const { activity, limit } = StatementsQuery.parse(req.query);
    const user = req.user;
    const all = can(user, "manageOrg");
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<{ statement: unknown }[]>`
      select statement from xapi_statements
      where true
        ${all ? tx`` : tx`and user_id = ${user.sub}`}
        ${activity ? tx`and object_id = ${activity}` : tx``}
      order by stored_at desc
      limit ${limit}
    `,
    );
    return { statements: rows.map((r) => r.statement) };
  });
}
