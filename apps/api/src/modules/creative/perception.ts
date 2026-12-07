/** Creative perception tests on a review version: the tests themselves and the answers to them. */
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  CreateCreativePerception,
  AnswerCreativePerception,
  type CreativePerceptionSummary,
  type CreativePerceptionDetail,
  type CreativePerceptionQuestion,
  type CreativePerceptionResponse,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
const Version = z.object({ id: z.uuid(), versionId: z.uuid() });
const Test = Version.extend({ testId: z.uuid() });
type TestRow = Omit<CreativePerceptionSummary, "createdAt"> & {
  createdAt: Date;
  questions: CreativePerceptionQuestion[];
};
const summary = ({ questions: _q, createdAt, ...t }: TestRow): CreativePerceptionSummary => ({
  ...t,
  createdAt: createdAt.toISOString(),
});
async function versionScope(tx: Tx, id: string, versionId: string) {
  const [v] = await tx<
    { mine: boolean; comment: boolean }[]
  >`select creative_version_owner(id) as mine,creative_version_access(id,'comment') as comment
  from creative_versions where id=${versionId} and creative_version_space(id)=${id}`;
  if (!v) throw notFound("creative version");
  return v;
}
async function loadTest(tx: Tx, id: string, versionId: string, testId: string) {
  await versionScope(tx, id, versionId);
  const [t] = await tx<TestRow[]>`select id,version_id,title,questions,closed,revision,created_at,
  creative_member_name(owner_id) as owner_name,creative_perception_owner(id) as mine,creative_perception_can_respond(id) as can_respond
  from creative_perception_tests where id=${testId} and version_id=${versionId}`;
  if (!t) throw notFound("creative perception test");
  return t;
}
async function detail(tx: Tx, id: string, versionId: string, testId: string): Promise<CreativePerceptionDetail> {
  const t = await loadTest(tx, id, versionId, testId);
  // The same query is safe for both authors and respondents: RLS hides the intention
  // until that respondent's immutable answer exists in this committed transaction.
  const [intent] = await tx<
    { intent: string }[]
  >`select intent from creative_perception_intents where test_id=${testId}`;
  const responses = await tx<(Omit<CreativePerceptionResponse, "createdAt"> & { createdAt: Date })[]>`
  select r.id,creative_member_name(r.author_id) as author_name,
   r.author_id=creative_current_member_id(${id}) as mine,r.answers,r.created_at
  from creative_perception_responses r where test_id=${testId} order by r.created_at,r.id limit 200
 `;
  return {
    test: summary(t),
    questions: t.questions,
    intent: intent?.intent ?? null,
    responses: responses.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  };
}
/** What the perception route parts share: built once per registration in creativePerceptionRoutes. */
type PerceptionRoutes = { app: FastifyInstance; sql: Sql; auth: ReturnType<typeof authOptions> };

/** Signed-in accounts only, and no test is cached on the way. */
const authOptions = (app: FastifyInstance) => ({
  preHandler: [
    app.authenticateAccount,
    async (_r: FastifyRequest, p: FastifyReply) => {
      p.header("Cache-Control", "private, no-store");
    },
  ],
});

/** Registers the perception test routes; the parts below share the options built here. */
export async function creativePerceptionRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const auth = authOptions(app);
  const ctx: PerceptionRoutes = { app, sql, auth };
  registerTestRoutes(ctx);
  registerResponseRoute(ctx);
}

/** A version's tests: listing, creating, reading and changing them. */
function registerTestRoutes({ app, sql, auth }: PerceptionRoutes) {
  app.get("/v1/creative/spaces/:id/reviews/:versionId/tests", auth, async (req) => {
    const { id, versionId } = Version.parse(req.params),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await versionScope(tx, id, versionId);
      const rows = await tx<TestRow[]>`select id,version_id,title,closed,revision,created_at,
    creative_member_name(owner_id) as owner_name,creative_perception_owner(id) as mine,creative_perception_can_respond(id) as can_respond
    from creative_perception_tests where version_id=${versionId} order by created_at desc,id limit 50`;
      return { tests: rows.map(summary) };
    });
  });
  app.post("/v1/creative/spaces/:id/reviews/:versionId/tests", auth, async (req, reply) => {
    const { id, versionId } = Version.parse(req.params),
      body = parseBody(CreateCreativePerception, req.body),
      actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${versionId},129))`;
      const v = await versionScope(tx, id, versionId);
      if (!v.mine || !v.comment) throw forbidden();
      const [count] = await tx<
        { n: number }[]
      >`select count(*)::int as n from creative_perception_tests where version_id=${versionId}`;
      if (count!.n >= 50) throw new HttpError(409, "creative_limit", "at most 50 perception tests per version");
      const questions = body.questions.map((q) => ({ ...q, id: randomUUID() }));
      const [t] = await tx<{ id: string }[]>`insert into creative_perception_tests(version_id,owner_id,title,questions)
    values(${versionId},creative_current_member_id(${id}),${body.title},${tx.json(questions)}) returning id`;
      await tx`insert into creative_perception_intents(test_id,intent) values(${t!.id},${body.intent})`;
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "perception.created", t!.id);
      return detail(tx, id, versionId, t!.id);
    });
    return reply.code(201).send(result);
  });
  app.get("/v1/creative/spaces/:id/reviews/:versionId/tests/:testId", auth, async (req) => {
    const { id, versionId, testId } = Test.parse(req.params),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, (tx) => detail(tx, id, versionId, testId));
  });
  app.patch("/v1/creative/spaces/:id/reviews/:versionId/tests/:testId", auth, async (req) => {
    const { id, versionId, testId } = Test.parse(req.params),
      body = parseBody(z.object({ revision: z.number().int().positive(), closed: z.boolean() }), req.body),
      actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${testId},130))`;
      const t = await loadTest(tx, id, versionId, testId);
      if (!t.mine) throw forbidden();
      const space = await requireCreativeMember(tx, id, false, true);
      const v = await versionScope(tx, id, versionId);
      if (!v.comment) throw forbidden();
      const rows =
        await tx`update creative_perception_tests set closed=${body.closed} where id=${testId} and revision=${body.revision} returning id`;
      if (!rows.length) throw new HttpError(409, "creative_conflict", "perception test has changed");
      await creativeEvent(tx, actor, space, "perception.updated", testId);
      return detail(tx, id, versionId, testId);
    });
  });
}

/** Answering a test. */
function registerResponseRoute({ app, sql, auth }: PerceptionRoutes) {
  app.post("/v1/creative/spaces/:id/reviews/:versionId/tests/:testId/responses", auth, async (req, reply) => {
    const { id, versionId, testId } = Test.parse(req.params),
      body = parseBody(AnswerCreativePerception, req.body),
      actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${testId},130))`;
      const t = await loadTest(tx, id, versionId, testId);
      if (
        body.answers.length !== t.questions.length ||
        new Set(body.answers.map((a) => a.questionId)).size !== body.answers.length
      )
        throw new HttpError(400, "invalid_body", "answer every question once");
      const answers = t.questions.map((q) => {
        const a = body.answers.find((a) => a.questionId === q.id);
        if (
          !a ||
          (q.kind === "text" && typeof a.value !== "string") ||
          (q.kind === "scale" && typeof a.value !== "number")
        )
          throw new HttpError(400, "invalid_body", "answer does not match its question");
        return a;
      });
      const [existing] = await tx<{ answers: typeof answers }[]>`select answers from creative_perception_responses
    where test_id=${testId} and author_id=creative_current_member_id(${id})`;
      if (existing) {
        if (
          existing.answers.length !== answers.length ||
          existing.answers.some((a, i) => a.questionId !== answers[i]?.questionId || a.value !== answers[i]?.value)
        )
          throw new HttpError(409, "creative_response_final", "answers cannot change after the intention is revealed");
        return detail(tx, id, versionId, testId);
      }
      if (!t.canRespond) throw forbidden();
      const [capacity] = await tx<
        { available: boolean }[]
      >`select creative_perception_capacity(${testId}) as available`;
      if (!capacity?.available) throw new HttpError(409, "creative_limit", "response limit reached");
      await tx`insert into creative_perception_responses(test_id,author_id,answers)
    values(${testId},creative_current_member_id(${id}),${tx.json(answers)})`;
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "perception.response", testId);
      return detail(tx, id, versionId, testId);
    });
    return reply.code(201).send(result);
  });
}
