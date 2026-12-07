import type { FastifyInstance } from "fastify";
import {
  AnswerQuestionRequest,
  AskQuestionRequest,
  ReviewDraftRequest,
  type OpenLiveQuestion,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { can, requirePermission } from "../../auth/plugin.js";
import { reindexCourse } from "../../ai/knowledge.js";
import { sendLiveAnswer } from "../../inbox/inbox.js";
import { moderated, requireLive, visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { delivered, pushDismissedQuestion, pushQuestion } from "./push.js";
import { IdParams, QuestionParams } from "./schemas.js";

/** Q&A in the room: asking, upvoting, and moderators answering or dismissing. */
export function questionRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, keyring, authed } = c;

  app.post("/v1/live-sessions/:id/questions", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { text } = parseBody(AskQuestionRequest, req.body);
    const user = req.user;
    const questionId = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      requireLive(await visible(tx, user, id));
      const [row] = await tx<{ id: string }[]>`
        insert into live_questions (tenant_id, session_id, author_id, text) values (${user.tid}, ${id}, ${user.sub}, ${text}) returning id
      `;
      return row!.id;
    });
    await pushQuestion(c, user.tid, id, questionId, user);
    return reply.status(201).send({ questionId });
  });

  app.post("/v1/live-sessions/:id/questions/:questionId/vote", authed, async (req) => {
    const { id, questionId } = QuestionParams.parse(req.params);
    const user = req.user;
    const voted = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      requireLive(await visible(tx, user, id));
      const [q] = await tx<
        { authorId: string }[]
      >`select author_id from live_questions where id = ${questionId} and session_id = ${id}`;
      if (!q) throw notFound("question");
      // Toggle: a second upvote takes the vote back.
      const removed =
        await tx`delete from live_question_votes where question_id = ${questionId} and user_id = ${user.sub}`;
      if (removed.count > 0) return false;
      await tx`insert into live_question_votes (tenant_id, question_id, user_id) values (${user.tid}, ${questionId}, ${user.sub})`;
      return true;
    });
    await pushQuestion(c, user.tid, id, questionId, user);
    return { voted };
  });

  app.post("/v1/live-sessions/:id/questions/:questionId/status", authed, async (req) => {
    const { id, questionId } = QuestionParams.parse(req.params);
    const body = parseBody(AnswerQuestionRequest, req.body);
    const user = req.user;
    const conversationId = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await moderated(tx, user, id);
      const [before] = await tx<{ text: string; status: string; answer: string | null }[]>`
        select text, status, answer from live_questions where id = ${questionId} and session_id = ${id} for update
      `;
      if (!before) throw notFound("question");
      const answer = body.answer?.trim() || before.answer;
      await tx`update live_questions set status = ${body.status}, answer = ${answer} where id = ${questionId}`;
      // A written answer (new or changed) goes to everyone who took part; spoken ones stay in the session.
      if (body.status !== "answered" || !answer || (before.status === "answered" && before.answer === answer))
        return null;
      return sendLiveAnswer(tx, keyring, {
        tenantId: user.tid,
        session: s,
        authorId: user.sub,
        question: before.text,
        answer,
      });
    });
    if (body.status === "dismissed") await pushDismissedQuestion(c, user.tid, id, questionId);
    else await pushQuestion(c, user.tid, id, questionId, user);
    delivered(c, user.tid, conversationId, user.sub);
    return { ok: true };
  });
}

/** The AI's draft answers, and the questions left open after sessions ended. */
export function answerRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, keyring, authed } = c;

  /** Moderators publish (optionally edited) or discard the AI draft answer to a question. */
  app.post("/v1/live-sessions/:id/questions/:questionId/draft", authed, async (req) => {
    const { id, questionId } = QuestionParams.parse(req.params);
    const body = parseBody(ReviewDraftRequest, req.body);
    const user = req.user;
    const { courseId, conversationId } = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await moderated(tx, user, id);
      const [q] = await tx<{ text: string; aiDraft: string | null; aiDraftStatus: string | null }[]>`
        select text, ai_draft, ai_draft_status from live_questions where id = ${questionId} and session_id = ${id} for update
      `;
      if (!q || q.aiDraftStatus !== "pending")
        throw new HttpError(409, "no_draft", "there is no pending draft for this question");
      if (body.action === "discard") {
        await tx`update live_questions set ai_draft_status = 'discarded' where id = ${questionId}`;
        return { courseId: s.courseId, conversationId: null };
      }
      const answer = body.answer ?? q.aiDraft ?? "";
      await tx`update live_questions set ai_draft_status = 'approved', status = 'answered', answer = ${answer} where id = ${questionId}`;
      const conversationId = answer.trim()
        ? await sendLiveAnswer(tx, keyring, {
            tenantId: user.tid,
            session: s,
            authorId: user.sub,
            question: q.text,
            answer,
          })
        : null;
      return { courseId: s.courseId, conversationId };
    });
    delivered(c, user.tid, conversationId, user.sub);
    // An approved answer becomes course knowledge the mentor can cite.
    if (body.action === "approve" && courseId) {
      reindexCourse(sql, user.tid, courseId).catch((err) => c.log.error({ err }, "reindex after approval failed"));
    }
    return { ok: true };
  });

  /** Questions left open in ended sessions, to follow up: the caller's sessions (admins: all). */
  app.get(
    "/v1/live-questions/open",
    { preHandler: [app.authenticate, requirePermission("teach")] },
    async (req): Promise<{ questions: OpenLiveQuestion[] }> => {
      const user = req.user;
      const rows = await withTenant(
        sql,
        { tenantId: user.tid, userId: user.sub },
        (tx) => tx<(Omit<OpenLiveQuestion, "createdAt" | "endedAt"> & { createdAt: Date; endedAt: Date | null })[]>`
      select q.id, q.text, coalesce(u.name, '') as author_name, (q.ai_draft_status = 'pending') as has_draft, q.created_at,
        s.id as session_id, s.title as session_title, s.ended_at,
        (select count(*)::int from live_question_votes v where v.question_id = q.id) as votes
      from live_questions q
      join live_sessions s on s.id = q.session_id
      left join users u on u.id = q.author_id
      where q.status = 'open' and s.status = 'ended'
        ${can(user, "manageOrg") ? tx`` : tx`and s.host_id = ${user.sub}`}
      order by s.ended_at desc nulls last, votes desc, q.created_at
      limit 200
    `,
      );
      return {
        questions: rows.map((r) => ({
          ...r,
          hasDraft: Boolean(r.hasDraft),
          createdAt: r.createdAt.toISOString(),
          endedAt: r.endedAt?.toISOString() ?? null,
        })),
      };
    },
  );
}
