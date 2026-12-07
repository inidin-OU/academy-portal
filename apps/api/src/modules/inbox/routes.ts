/**
 * The inbox routes. The lists, contacts, conversation, writing and blocking groups live in routes/; reporting a
 * message and asking about a lesson stay here, as they file support tickets and check lesson access.
 */
import type { FastifyInstance } from "fastify";
import { AskLessonQuestionRequest, ReportMessageRequest, type Role } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requireUnrestricted } from "../../policy/person-rights.js";
import { can } from "../../auth/plugin.js";
import { F_BODY, F_SUBJECT, startConversation, type InboxDeps } from "../../inbox/inbox.js";
import { studyable } from "../learning/routes.js";
import { accountIdOf } from "../../auth/accounts.js";
import { fileTicket } from "../tickets/routes.js";
import { noteTicket, ticketCall } from "../tickets/console.js";
import { IdParams, inboxRoutesContext, type InboxRoutesContext } from "./routes/shared.js";
import { registerInboxListRoutes } from "./routes/lists.js";
import { registerInboxContactsRoute } from "./routes/contacts.js";
import { registerConversationRoute } from "./routes/conversation.js";
import { registerReplyRoute, registerStartConversationRoute } from "./routes/writing.js";
import { registerBlockRoutes } from "./routes/blocks.js";

/**
 * Inbox: the organisation's own people write to every colleague, and to the learners they share a
 * course or class with; learners from its public catalog write to the trainers of what they learn
 * and their course mates; trainers and admins write to everyone. Contacts lists them by class,
 * course, live session and team. People block others (not the administrators); a reported
 * message opens a support ticket. Questions from a lesson go to the course's author and the teachers of the
 * learner's classes in the course (or, without any, to the admins).
 */
export async function inboxRoutes(app: FastifyInstance, deps: InboxDeps) {
  const ctx = inboxRoutesContext(app, deps);
  registerInboxListRoutes(ctx);
  registerInboxContactsRoute(ctx);
  registerStartConversationRoute(ctx);
  registerConversationRoute(ctx);
  registerReplyRoute(ctx);

  // ── Blocking and reporting ─────────────────────────────────────────────

  registerBlockRoutes(ctx);
  registerReportRoute(ctx);
  registerLessonQuestionRoute(ctx);
}

/** Registers the route that reports a message as a support ticket. */
function registerReportRoute(ctx: InboxRoutesContext) {
  const { app, deps, sql, keyring, authed } = ctx;

  /**
   * Reports a message someone else wrote: a support ticket with the message quoted, to the
   * organisation's administrators, or to the platform when an administrator wrote it.
   */
  app.post("/v1/inbox/messages/:id/report", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { reason } = parseBody(ReportMessageRequest, req.body);
    const user = req.user;
    const found = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [m] = await tx<
        {
          conversationId: string;
          authorId: string | null;
          authorName: string | null;
          authorRoles: Role[] | null;
          body: string;
          subject: string;
          createdAt: Date;
        }[]
      >`
        select m.conversation_id, m.author_id, u.name as author_name, u.roles as author_roles, m.body, c.subject, m.created_at
        from messages m join conversations c on c.id = m.conversation_id
        join conversation_members me on me.conversation_id = m.conversation_id and me.user_id = ${user.sub}
        left join users u on u.id = m.author_id
        where m.id = ${id}
      `;
      if (!m) throw notFound("message");
      if (m.authorId === user.sub) throw new HttpError(400, "own_message", "you can't report your own message");
      return {
        ...m,
        body: await keyring.decryptOr(tx, user.tid, F_BODY, m.body, ""),
        subject: await keyring.decryptOr(tx, user.tid, F_SUBJECT, m.subject, ""),
      };
    });
    const author = found.authorName ?? "?";
    const quoted = found.body
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    // The same person reporting the same message again adds to the open ticket instead of filing
    // another one.
    const open = await ticketCall<string | null>(sql, "ticket_open_report", user.sub, id);
    if (open) {
      if (reason)
        await noteTicket(sql, open, {
          body: reason,
          authorAccountId: await accountIdOf(sql, user),
          authorUserId: user.sub,
        });
      return reply.status(200).send({ ticketId: open });
    }
    const ticket = await fileTicket(
      { sql, mailer: deps.mailer, config: deps.config, log: app.log },
      {
        tenantId: user.tid,
        reporterAccountId: await accountIdOf(sql, user),
        reporterUserId: user.sub,
        reporterName: user.name,
        // Someone has to judge it who didn't write it.
        queue: found.authorRoles && can({ roles: found.authorRoles }, "manageOrg") ? "platform" : "organisation",
        subject: `${author}: ${found.subject}`,
        category: "report",
        priority: "high",
        body: [reason, `${author}, ${found.createdAt.toISOString()}:`, quoted].filter(Boolean).join("\n\n"),
        context: { page: `/inbox?c=${found.conversationId}`, messageId: id },
      },
    );
    return reply.status(201).send({ ticketId: ticket.id });
  });
}

/** Registers the route that sends a question about a lesson to the course's trainers. */
function registerLessonQuestionRoute(context: InboxRoutesContext) {
  const { app, deps, sql, keyring, authed, after } = context;

  /** A question about a lesson, with the slide or video position, to the course's trainers. */
  app.post("/v1/learning-objects/:id/questions", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    // Their own messages: not while they restrict communications (ADR 0297).
    await requireUnrestricted(deps.sql, req.user, "communications");
    const body = parseBody(AskLessonQuestionRequest, req.body);
    const user = req.user;
    const conversationId = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      const [course] = await tx<
        { title: string; createdBy: string | null }[]
      >`select title, created_by from courses where id = ${ctx.courseId}`;
      let recipients = await tx<{ id: string }[]>`
        select u.id from users u
        where u.erased_at is null and u.id <> ${user.sub} and (
          u.id = ${course?.createdBy ?? null}
          or u.id in (
            select t.user_id from course_class_assignments a
            join class_members t on t.class_id = a.class_id and t.role = 'teacher'
            join class_members l on l.class_id = a.class_id and l.user_id = ${user.sub}
            where a.course_id = ${ctx.courseId}
          )
        )
      `;
      if (!recipients.length) {
        recipients = await tx<
          { id: string }[]
        >`select id from users where erased_at is null and id <> ${user.sub} and roles_can(roles, 'manageOrg')`;
      }
      if (!recipients.length) throw new HttpError(409, "no_recipient", "there is nobody to send the question to");
      return startConversation(tx, keyring, {
        tenantId: user.tid,
        kind: "question",
        subject: ctx.learningObject.title,
        context: {
          courseId: ctx.courseId,
          courseTitle: course?.title,
          learningObjectId: ctx.learningObject.id,
          learningObjectTitle: ctx.learningObject.title,
          ...(body.slide !== undefined && { slide: body.slide }),
          ...(body.positionMs !== undefined && { positionMs: body.positionMs }),
        },
        createdBy: user.sub,
        memberIds: recipients.map((r) => r.id),
        body: body.text,
      });
    });
    after(user.tid, conversationId, user.sub);
    return reply.status(201).send({ id: conversationId });
  });
}
