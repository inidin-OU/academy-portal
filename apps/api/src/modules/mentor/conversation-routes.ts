/** The companion's conversations: starting one, the list, one with its messages, and rating an answer. */
import type { FastifyInstance } from "fastify";
import { CreateConversationRequest, MentorFeedbackRequest, type MentorScope } from "@academy/contracts";
import { can } from "../../auth/plugin.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { wishOf } from "../../companion/plan.js";
import { tenantDaySql } from "../../time/customer.js";
import * as catalog from "../catalog/repo.js";
import { askKnowledgeAllowed } from "./access.js";
import { ownConversation, toConversation, type MentorContext } from "./context.js";
import { IdParams, toMessage, type MessageRow } from "./messages.js";

export function conversationRoutes(app: FastifyInstance, c: MentorContext) {
  const { sql, personKeys, companion, materialOf, inMaterial, asPerson, openTitle, openMessage } = c;
  app.post("/v1/mentor/conversations", companion, async (req, reply) => {
    const { courseId, scope } = parseBody(CreateConversationRequest, req.body);
    const user = req.user;
    const at = materialOf(req);
    if (scope === "plan" && courseId)
      throw new HttpError(400, "validation_failed", "courseId: planning is about what to learn, not one course");
    if (scope === "knowledge") {
      if (courseId)
        throw new HttpError(
          400,
          "validation_failed",
          "courseId: questions about the knowledge aren't about one course",
        );
      if (!(await askKnowledgeAllowed(sql, at)))
        throw new HttpError(
          403,
          "knowledge_not_offered",
          "your organisation doesn't offer questions about its knowledge",
        );
    }
    if (courseId) {
      // The course is the organisation's where the session is: checked there, as that membership.
      await inMaterial(at, async (tx) => {
        const course = await catalog.getCourse(tx, courseId);
        if (!course || (!can(at, "teach") && !(await catalog.canAccess(tx, courseId, at.sub))))
          throw notFound("course");
      });
    }
    // Whose material the conversation is about (a course, the knowledge): it goes on only there (ADR 0352).
    const context = courseId || scope === "knowledge" ? at.tid : null;
    const conversation = await asPerson(user, async (tx) => {
      const [c] = await tx<
        { id: string; scope: MentorScope; courseId: string | null; title: string; createdAt: Date }[]
      >`
        insert into mentor_conversations (tenant_id, user_id, course_id, scope, context_tenant_id) values (${user.tid}, ${user.sub}, ${courseId ?? null}, ${scope}, ${context})
        returning id, scope, course_id, title, created_at
      `;
      return toConversation(c!);
    });
    return reply.status(201).send({ conversation });
  });

  app.get("/v1/mentor/conversations", companion, async (req) => {
    const user = req.user;
    const rows = await asPerson(user, (tx) =>
      tx<{ id: string; scope: MentorScope; courseId: string | null; title: string; createdAt: Date }[]>`
      select id, scope, course_id, title, created_at from mentor_conversations c where user_id = ${user.sub}
        -- A practice session's conversation belongs to the language trainer (ADR 0219).
        and not exists (select 1 from language_sessions s where s.conversation_id = c.id)
      order by created_at desc limit 30
    `.then(async (list) => Promise.all(list.map(async (c) => ({ ...c, title: await openTitle(tx, user, c.title) })))),
    );
    return { conversations: rows.map(toConversation) };
  });

  app.get("/v1/mentor/conversations/:id", companion, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return asPerson(user, async (tx) => {
      const c = await ownConversation(tx, user, id);
      const messages = await tx<MessageRow[]>`select * from mentor_messages where conversation_id = ${id} order by seq`;
      const opened = await Promise.all(messages.map((m) => openMessage(tx, user, m)));
      const wish =
        c.scope === "plan" ? await wishOf(tx, personKeys, { tenantId: user.tid, userId: user.sub }, id) : undefined;
      return {
        conversation: {
          ...toConversation({ ...c, title: await openTitle(tx, user, c.title) }),
          messages: opened.map(toMessage),
          ...(wish !== undefined ? { wish } : {}),
        },
      };
    });
  });
}

/** Rating an answer: counted on the day of the answer, without the person. */
export function messageFeedbackRoutes(app: FastifyInstance, c: MentorContext) {
  const { companion, asPerson } = c;
  app.post("/v1/mentor/messages/:id/feedback", companion, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { rating } = parseBody(MentorFeedbackRequest, req.body);
    const user = req.user;
    await asPerson(user, async (tx) => {
      const [m] = await tx<{ feedback: -1 | 1 | null; createdAt: Date }[]>`
        select feedback, created_at from mentor_messages where id = ${id} and role = 'assistant' and user_id = ${user.sub} for update
      `;
      if (!m) throw notFound("message");
      if (m.feedback === rating) return;
      await tx`update mentor_messages set feedback = ${rating} where id = ${id}`;
      // Counted on the day of the answer, without the person.
      const up = (rating === 1 ? 1 : 0) - (m.feedback === 1 ? 1 : 0);
      const down = (rating === -1 ? 1 : 0) - (m.feedback === -1 ? 1 : 0);
      await tx`
        insert into companion_stats (tenant_id, day, rated_up, rated_down)
        values (${user.tid}, ${tenantDaySql(tx, user.tid, m.createdAt)}, ${Math.max(up, 0)}, ${Math.max(down, 0)})
        on conflict (tenant_id, day) do update
          set rated_up = greatest(companion_stats.rated_up + ${up}, 0), rated_down = greatest(companion_stats.rated_down + ${down}, 0)
      `;
    });
    return { ok: true };
  });
}
