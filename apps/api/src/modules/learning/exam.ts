import type postgres from "postgres";
import { QuizQuestion, shuffled, type QuizContent } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";

/** Answers arriving this long after the deadline still count (network, a slow click). */
export const GRACE_SECONDS = 30;

interface Ctx {
  learningObject: { id: string };
  courseId: string;
  /** The lesson's own course when it is learned through a course that links it (ADR 0559). */
  sourceCourseId?: string;
}

/** The quiz's rules fixed at the start of an attempt: the attempt is graded by them (ADR 0564). */
export type QuizRules = Omit<QuizContent, "questions">;

/**
 * One person's attempts at one quiz happen one after the other (ADR 0564): starting and handing in take this lock
 * first, before any other, so two starts can't draw twice and two answers can't both pass the attempt limit.
 */
export async function lockQuiz(tx: Tx, userId: string, learningObjectId: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`quiz-session:${userId}:${learningObjectId}`}, 0))`;
}

/**
 * Attempts count from the person's open round of a required training (so a renewal starts afresh), otherwise all of
 * them (ADR 0050). The round may be one for this course, for the lesson's own course when it is learned through a
 * link (ADR 0559), or for a programme that holds either (ADR 0042); the latest one opened counts (ADR 0564).
 */
async function attemptsSince(tx: Tx, userId: string, ctx: Ctx): Promise<Date | null> {
  const courses = [ctx.courseId, ...(ctx.sourceCourseId ? [ctx.sourceCourseId] : [])];
  const [r] = await tx<{ since: Date | null }[]>`
    select max(r.opened_at) as since from training_records r join training_requirements q on q.id = r.requirement_id
    where r.user_id = ${userId} and r.status = 'open'
      and (q.course_id in ${tx(courses)} or q.course_id in (
        select b.program_id from program_blocks b join program_courses pc on pc.block_id = b.id
        where pc.course_id in ${tx(courses)}))
  `;
  return r?.since ?? null;
}

/** Running attempts past their deadline and grace are over: they count as failed at their deadline (ADR 0499). */
async function expireRunning(tx: Tx, userId: string, learningObjectId: string): Promise<void> {
  await tx`
    update quiz_sessions set state = 'expired', submitted_at = coalesce(submitted_at, now())
    where user_id = ${userId} and learning_object_id = ${learningObjectId} and state = 'active'
      and deadline_at is not null and deadline_at + make_interval(secs => ${GRACE_SECONDS}) < now()
  `;
}

/**
 * Refuses an attempt beyond the limit or within the pause after a failed one; answers how many are left.
 * A timed attempt that ran out unsubmitted counts as failed (ADR 0499).
 */
export async function checkAttemptRules(tx: Tx, userId: string, ctx: Ctx, quiz: QuizContent): Promise<number | null> {
  if (!quiz.maxAttempts && !quiz.cooldownMinutes) return null;
  const since = await attemptsSince(tx, userId, ctx);
  // A timed attempt whose time ran out without being handed in counts as a failed one, at its deadline:
  // otherwise starting, reading the questions and letting the time run out would cost nothing.
  const [row] = await tx<{ n: number; lastAt: Date | null; lastPassed: boolean | null }[]>`
    with tried as (
      select created_at as at, passed from quiz_attempts
      where user_id = ${userId} and learning_object_id = ${ctx.learningObject.id} and kind = 'quiz'
        ${since ? tx`and created_at >= ${since}` : tx``}
      union all
      select deadline_at as at, false as passed from quiz_sessions
      where user_id = ${userId} and learning_object_id = ${ctx.learningObject.id} and attempt_id is null
        and state in ('active', 'expired')
        and deadline_at is not null and deadline_at + make_interval(secs => ${GRACE_SECONDS}) < now()
        ${since ? tx`and started_at >= ${since}` : tx``}
    )
    select count(*)::int as n, max(at) as last_at, (array_agg(passed order by at desc))[1] as last_passed
    from tried
  `;
  const used = row?.n ?? 0;
  if (quiz.maxAttempts && used >= quiz.maxAttempts) {
    throw new HttpError(409, "quiz_no_attempts_left", "no attempts left for this quiz", {
      maxAttempts: quiz.maxAttempts,
    });
  }
  if (quiz.cooldownMinutes && row?.lastAt && row.lastPassed === false) {
    const retryAt = new Date(row.lastAt.getTime() + quiz.cooldownMinutes * 60_000);
    if (retryAt.getTime() > Date.now())
      throw new HttpError(409, "quiz_cooldown", "wait before the next attempt", { retryAt: retryAt.toISOString() });
  }
  return quiz.maxAttempts ? quiz.maxAttempts - used : null;
}

/**
 * What comes after an attempt handed in, so the result doesn't invite a try the rules refuse (ADR 0499):
 * the attempts left after it (`before` as checkAttemptRules answered it) and, after a failed one, the pause's end.
 */
export function nextTry(before: number | null, passed: boolean, quiz: QuizContent) {
  const attemptsLeft = before === null ? null : before - 1;
  const retryAt =
    !passed && quiz.cooldownMinutes ? new Date(Date.now() + quiz.cooldownMinutes * 60_000).toISOString() : null;
  return { attemptsLeft, retryAt };
}

/** The questions of one attempt: the quiz's own and `count` drawn from its banks, shuffled when asked. */
export async function drawQuestions(tx: Tx, quiz: QuizContent): Promise<QuizQuestion[]> {
  let questions = [...quiz.questions];
  if (quiz.draw) {
    const rows = await tx<{ id: string; question: unknown }[]>`
      select id, question from bank_questions where bank_id in ${tx(quiz.draw.bankIds)}
      order by random() limit ${quiz.draw.count}
    `;
    // Bank questions get ids of their own, so they never clash with the quiz's.
    const drawn = rows.flatMap((r) => {
      const parsed = QuizQuestion.safeParse({ ...(r.question as object), id: `bank:${r.id}` });
      return parsed.success ? [parsed.data] : [];
    });
    questions = [...questions, ...drawn];
  }
  if (!questions.length) throw new HttpError(409, "quiz_empty", "the question banks of this quiz are empty");
  if (quiz.shuffle)
    questions = shuffled(questions).map((q) => (q.type === "order" ? q : { ...q, options: shuffled(q.options) }));
  return questions;
}

export interface SessionRow {
  id: string;
  questions: QuizQuestion[];
  deadlineAt: Date | null;
  startedAt: Date;
  /** Null for attempts started before ADR 0564: they are graded by the quiz as it is. */
  rules: QuizRules | null;
  courseVersionId: string | null;
}

/** Starts an attempt, or continues the one still running (its questions and deadline stay). Call under lockQuiz. */
export async function startSession(
  tx: Tx,
  tenantId: string,
  userId: string,
  ctx: Ctx,
  quiz: QuizContent,
): Promise<SessionRow> {
  const id = ctx.learningObject.id;
  await expireRunning(tx, userId, id);
  const [open] = await tx<SessionRow[]>`
    select id, questions, deadline_at, started_at, rules, course_version_id from quiz_sessions
    where user_id = ${userId} and learning_object_id = ${id} and state = 'active'
  `;
  // One started before the person's current round began belongs to the round before, one without a time limit whose
  // course changed since its start was asked from content no longer there: both are left (ADR 0564).
  if (open && ((await beforeRound(tx, userId, ctx, open)) || (await changedUntimed(tx, ctx, open)))) {
    await tx`update quiz_sessions set state = 'abandoned', submitted_at = now() where id = ${open.id}`;
  } else if (open) return open;
  const questions = await drawQuestions(tx, quiz);
  const rules: QuizRules = Object.fromEntries(Object.entries(quiz).filter(([k]) => k !== "questions")) as QuizRules;
  // The version of the lesson's own course that holds the questions now (ADR 0040).
  const [made] = await tx<SessionRow[]>`
    insert into quiz_sessions (tenant_id, user_id, learning_object_id, deadline_at, questions, rules, course_version_id)
    values (${tenantId}, ${userId}, ${id},
      ${quiz.timeLimitSeconds ? tx`now() + make_interval(secs => ${quiz.timeLimitSeconds})` : null},
      ${tx.json(questions as unknown as postgres.JSONValue)}, ${tx.json(rules as unknown as postgres.JSONValue)},
      course_version_now((select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = ${id})))
    returning id, questions, deadline_at, started_at, rules, course_version_id
  `;
  return made!;
}

/**
 * Whether an attempt without a time limit was started on another version of the lesson's course than the one that
 * holds it now (ADR 0564): such an attempt could otherwise keep questions and a pass mark the trainers have since
 * corrected for as long as it is left open. A timed one ends by itself and is graded by its start.
 */
async function changedUntimed(tx: Tx, ctx: Ctx, s: SessionRow): Promise<boolean> {
  if (s.deadlineAt) return false;
  const [now] = await tx<{ id: string | null }[]>`
    select course_version_now((select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id
      where lo.id = ${ctx.learningObject.id})) as id`;
  return (now?.id ?? null) !== s.courseVersionId;
}

/** Whether an attempt began before the person's current round of a required training for the course. */
async function beforeRound(tx: Tx, userId: string, ctx: Ctx, s: { startedAt: Date }): Promise<boolean> {
  const since = await attemptsSince(tx, userId, ctx);
  return !!since && s.startedAt < since;
}

/**
 * The started attempt an answer belongs to; refused when it is someone else's, used, past its deadline or from
 * before the person's current round. Call under lockQuiz.
 */
export async function claimSession(
  tx: Tx,
  userId: string,
  ctx: Ctx,
  sessionId: string | undefined,
): Promise<SessionRow> {
  if (!sessionId) throw new HttpError(400, "quiz_start_required", "start the attempt first");
  const [s] = await tx<(SessionRow & { state: string })[]>`
    select id, questions, deadline_at, started_at, rules, course_version_id, state from quiz_sessions
    where id = ${sessionId} and user_id = ${userId} and learning_object_id = ${ctx.learningObject.id}
    for update
  `;
  if (!s) throw new HttpError(404, "not_found", "attempt not found");
  if (s.state === "submitted") throw new HttpError(409, "quiz_already_submitted", "this attempt was already handed in");
  if (s.state === "abandoned") throw new HttpError(409, "quiz_round_changed", "start a new attempt for the new round");
  // The refusal rolls the request back: the next start marks the attempt (expired or left) for good.
  if (s.state === "expired" || (s.deadlineAt && s.deadlineAt.getTime() + GRACE_SECONDS * 1000 < Date.now()))
    throw new HttpError(409, "quiz_time_over", "the time for this attempt is over");
  if (await beforeRound(tx, userId, ctx, s))
    throw new HttpError(409, "quiz_round_changed", "start a new attempt for the new round");
  if (await changedUntimed(tx, ctx, s))
    throw new HttpError(409, "quiz_changed", "the quiz was changed since this attempt started: start a new one");
  return s;
}

/** Records the attempt handed in for a started one. */
export async function closeSession(tx: Tx, sessionId: string, attemptId: string): Promise<void> {
  await tx`update quiz_sessions set state = 'submitted', submitted_at = now(), attempt_id = ${attemptId} where id = ${sessionId}`;
}

/** The database's time now, for a countdown that doesn't trust the device's clock (ADR 0564). */
export async function serverNow(tx: Tx): Promise<string | undefined> {
  const [row] = await tx<{ now: Date }[]>`select clock_timestamp() as now`;
  return row?.now.toISOString();
}

/**
 * A trainer can't start a course over while it is a required training of theirs with a round still open, for the
 * course or a programme holding it: starting over would give back the attempts of its exams (ADR 0564).
 */
export async function refuseStartOverInOpenTraining(tx: Tx, userId: string, courseId: string): Promise<void> {
  const [open] = await tx`
    select 1 from training_records r join training_requirements q on q.id = r.requirement_id
    where r.user_id = ${userId} and r.status = 'open'
      and (q.course_id = ${courseId} or q.course_id in (
        select b.program_id from program_blocks b join program_courses pc on pc.block_id = b.id where pc.course_id = ${courseId}))
    limit 1`;
  if (open)
    throw new HttpError(
      409,
      "training_reset_forbidden",
      "the course is a required training of yours that is still open",
    );
}
