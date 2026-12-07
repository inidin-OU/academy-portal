/** Practice from weak spots (HLD §4, adaptive practice prompts): questions on what the person misses most, and their answers. */
import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  AnswerPracticeRequest,
  GeneratePracticeRequest,
  gradeQuestion,
  QuizContent,
  toPublicQuestion,
  type PracticeSet,
  type QuizQuestion,
} from "@academy/contracts";
import { MASTERED } from "../../adaptive/bkt.js";
import { notifyMastery } from "../../adaptive/consumer.js";
import { recordEvidence } from "../../adaptive/mastery.js";
import { retrieve, toSource } from "../../ai/knowledge.js";
import { PRACTICE_SYSTEM } from "../../ai/prompts.js";
import { InvalidOutputError, RefusalError } from "../../ai/provider.js";
import { can, type Claims } from "../../auth/plugin.js";
import { admitPlatformAi } from "../../auth/premium.js";
import { withTenant, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { profilingOff } from "../../policy/person-rights.js";
import * as catalog from "../catalog/repo.js";
import { learnerAi } from "./access.js";
import { learnerProfile, type MentorContext } from "./context.js";
import { IdParams } from "./messages.js";

/** Structured-output schema for practice questions: kept simple, then validated as a QuizContent. */
const PracticeOutput = z.object({
  questions: z.array(
    z.object({
      prompt: z.string(),
      options: z.array(z.string()),
      correctOptionIndexes: z.array(z.number().int()),
      explanation: z.string(),
    }),
  ),
});

type PracticeBody = z.output<typeof GeneratePracticeRequest>;

/** The course, the skills to practise (least mastered, else most missed) and the passages on them. */
async function weakSpots(tx: Tx, user: Claims, body: PracticeBody) {
  const course = await catalog.getCourse(tx, body.courseId);
  if (!course || (!can(user, "teach") && !(await catalog.canAccess(tx, body.courseId, user.sub))))
    throw notFound("course");
  // Weakest first: items with the most failed attempts (quizzes and in-video checks).
  const weak = await tx<{ title: string; skillTags: string[]; misses: number }[]>`
      select lo.title, lo.skill_tags, count(*) filter (where not a.passed)::int as misses
      from quiz_attempts a
      join learning_objects lo on lo.id = a.learning_object_id
      join course_modules m on m.id = lo.module_id
      where m.course_id = ${body.courseId} and a.user_id = ${user.sub}
      group by lo.id, lo.title, lo.skill_tags
      having count(*) filter (where not a.passed) > 0
      order by misses desc
      limit 5
    `;
  // Prefer the mastery model: the course's skills with evidence, least mastered first; not from
  // the old estimates of a person who objects to profiling or restricts evaluation (ADR 0301).
  const courseTags = [...new Set(course.modules.flatMap((m) => m.learningObjects.flatMap((lo) => lo.skillTags)))];
  const unmastered =
    courseTags.length && !(await profilingOff(tx, user.sub))
      ? await tx<{ key: string }[]>`
          select s.key from mastery m join skills s on s.id = m.skill_id
          where m.user_id = ${user.sub} and m.evidence_count > 0 and m.p_mastery < ${MASTERED} and s.key in ${tx(courseTags)}
          order by m.p_mastery
          limit 5
        `
      : [];
  const focus = unmastered.length
    ? unmastered.map((u) => u.key)
    : [...new Set(weak.flatMap((w) => (w.skillTags.length ? w.skillTags : [w.title])))].slice(0, 5);
  const query =
    (focus.length ? focus.join(" ").replace(/[._-]/g, " ") : course.title) + " " + weak.map((w) => w.title).join(" ");
  let chunks = await retrieve(tx, {
    query,
    courseId: body.courseId,
    includeDrafts: can(user, "teach"),
    userId: user.sub,
    limit: 6,
  });
  if (chunks.length === 0)
    chunks = await retrieve(tx, { query: course.title, courseId: body.courseId, includeDrafts: true, limit: 6 });
  return {
    course,
    focus: focus.length ? focus : ["course review"],
    chunks,
    learner: await learnerProfile(tx, user.sub),
  };
}

/** Normalises the model's questions into validated quiz questions; drops any malformed ones. */
function quizQuestions(generated: z.output<typeof PracticeOutput>["questions"], count: number): QuizQuestion[] {
  const questions: QuizQuestion[] = [];
  for (const [i, q] of generated.slice(0, count).entries()) {
    const options = q.options.map((text, j) => ({ id: String.fromCharCode(97 + j), text }));
    const candidate = {
      id: `q${i + 1}`,
      prompt: q.prompt,
      options,
      correctOptionIds: q.correctOptionIndexes.filter((x) => x >= 0 && x < options.length).map((x) => options[x]!.id),
      explanation: q.explanation,
    };
    const ok = QuizContent.safeParse({ questions: [candidate] });
    if (ok.success) questions.push(ok.data.questions[0]!);
  }
  return questions;
}

function generatePracticeRoute(app: FastifyInstance, c: MentorContext) {
  const { sql, redis, gateway } = c;
  app.post("/v1/mentor/practice", c.practising, async (req, reply) => {
    const body = parseBody(GeneratePracticeRequest, req.body);
    const user = req.user;
    const tenantId = user.tid;
    const { course, focus, chunks, learner } = await withTenant(sql, { tenantId }, (tx) => weakSpots(tx, user, body));
    if (chunks.length === 0)
      throw new HttpError(409, "no_material", "this course has no material to practise from yet");

    const ai = await learnerAi(sql, user);
    const provider = ai.platform
      ? await gateway.platformProvider("chat.practice")
      : await gateway.providerFor(tenantId, "chat.practice");
    await gateway.admit(tenantId, user.sub, "learning");
    if (ai.platform) await admitPlatformAi(sql, redis, user.acc!);
    const started = Date.now();
    let result;
    try {
      result = await provider.generateJson({
        feature: "practice",
        system: PRACTICE_SYSTEM,
        prompt: `Write exactly ${body.count} questions targeting: ${focus.join(", ")} (course: "${course.title}"). Give each 3 or 4 options and at least one correct option.${
          learner?.level ? ` Pitch them for a learner who rates themselves ${learner.level}.` : ""
        }`,
        sources: chunks.map(toSource),
        schema: PracticeOutput,
      });
    } catch (err) {
      if (err instanceof RefusalError)
        throw new HttpError(422, "refused", "practice could not be generated for this material");
      if (err instanceof InvalidOutputError)
        throw new HttpError(502, "bad_generation", "could not generate valid questions; try again");
      throw err;
    }
    await gateway.record({
      tenantId,
      userId: user.sub,
      feature: "practice",
      provider: ai.platform ? `platform:${provider.name}` : provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });

    const questions = quizQuestions(result.value.questions, body.count);
    if (questions.length === 0)
      throw new HttpError(502, "bad_generation", "could not generate valid questions; try again");

    const set = await withTenant(sql, { tenantId }, async (tx) => {
      const [row] = await tx<{ id: string; createdAt: Date }[]>`
        insert into practice_sets (tenant_id, user_id, course_id, focus, questions)
        values (${tenantId}, ${user.sub}, ${body.courseId}, ${tx.array(focus)}, ${tx.json(questions as unknown as postgres.JSONValue)})
        returning id, created_at
      `;
      await appendEvent(
        tx,
        tenantId,
        "practice.generated",
        { practiceSetId: row!.id, userId: user.sub, courseId: body.courseId, focus },
        `practice/${row!.id}`,
      );
      return row!;
    });
    const practice: PracticeSet = {
      id: set.id,
      courseId: body.courseId,
      focus,
      questions: questions.map(toPublicQuestion),
      createdAt: set.createdAt.toISOString(),
    };
    return reply.status(201).send({ practice });
  });
}

function answerPracticeRoute(app: FastifyInstance, c: MentorContext) {
  const { hub } = c;
  app.post("/v1/mentor/practice/:id/answers", c.practising, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { answers } = parseBody(AnswerPracticeRequest, req.body);
    const user = req.user;
    const { score, results, changed } = await withTenant(c.sql, { tenantId: user.tid }, async (tx) => {
      const [set] = await tx<{ questions: QuizQuestion[]; focus: string[]; answeredAt: Date | null }[]>`
        select questions, focus, answered_at from practice_sets where id = ${id} and user_id = ${user.sub} for update
      `;
      if (!set) throw notFound("practice set");
      const results = set.questions.map((q) => ({
        questionId: q.id,
        correct: gradeQuestion(q, answers[q.id]),
        correctOptionIds: q.correctOptionIds,
        explanation: q.explanation,
      }));
      const score = results.filter((r) => r.correct).length / results.length;
      // The first submission is evidence for the focus skills; retries after seeing the answers are not.
      if (set.answeredAt) return { score, results, changed: [] };
      await tx`update practice_sets set answered_at = now() where id = ${id}`;
      const changed = await recordEvidence(tx, {
        tenantId: user.tid,
        userId: user.sub,
        skillKeys: set.focus,
        correct: score >= 0.7,
        source: "practice",
      });
      return { score, results, changed };
    });
    await notifyMastery(hub, user.tid, user.sub, changed);
    return { score, results };
  });
}

/** Practice questions and their answers; in the old route order. */
export function practiceRoutes(app: FastifyInstance, c: MentorContext) {
  generatePracticeRoute(app, c);
  answerPracticeRoute(app, c);
}
