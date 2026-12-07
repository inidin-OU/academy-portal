/**
 * Support tickets for the portal: filing one from the portal's own code, and the routes under Help, registered in
 * parts on one app. The ticket system itself is the admin console's.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { Readable } from "node:stream";
import { z } from "zod";
import {
  CreateCannedReplyRequest,
  CreateTicketRequest,
  MergeTicketRequest,
  RateTicketRequest,
  TicketListQuery,
  TicketReplyRequest,
  UpdateTicketRequest,
  type TicketAssignee,
  type TicketCannedReply,
  type TicketCategory,
  type TicketPriority,
  type TicketQueue,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import type { ObjectStore } from "../../storage/store.js";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import {
  fileTicketInConsole,
  notePortalWebUrl,
  ticketCall,
  type ConsoleTicket,
  type ConsoleTicketView,
} from "./console.js";
import { registerTicketDownloads, registerTicketUpload } from "./files.js";
import type { TicketContext } from "./shared.js";
import { ticketViews } from "./views.js";

const IdParams = z.object({ id: z.uuid() });

/** The services a ticket is filed with; only `sql` is needed. */
export interface TicketDeps {
  sql: Sql;
  mailer: Mailer;
  config: Config;
  log: { warn(obj: unknown, msg?: string): void };
}

/**
 * Opens a ticket in a queue the portal chooses (a reported message, a server alert, a privacy notice,
 * an order for the team …): the console files it and tells those who handle it (its ADR 0004).
 */
export async function fileTicket(
  deps: Partial<TicketDeps> & Pick<TicketDeps, "sql">,
  input: {
    tenantId: string | null;
    reporterAccountId: string | null;
    reporterUserId: string | null;
    reporterName: string;
    queue: TicketQueue;
    subject: string;
    category: TicketCategory;
    priority: TicketPriority;
    body: string;
    context: Record<string, string>;
  },
): Promise<{ id: string; messageId: string }> {
  const r = await fileTicketInConsole(deps.sql, { ...input, subject: input.subject.slice(0, 200) });
  return { id: r.id, messageId: r.messageId };
}

/**
 * Support tickets (ADR 0026, 0457), opened under Help. The ticket system is the admin console's:
 * these routes ask its functions, which decide who sees and does what (members reach their
 * organisation's administrators; administrators, learners from the catalog and people without an
 * organisation reach the platform's team, which works in the console) and send the mails.
 */
export async function ticketRoutes(
  app: FastifyInstance,
  { sql, store, config }: { sql: Sql; store: ObjectStore; mailer: Mailer; config: Config },
) {
  const signedIn = { preHandler: [app.authenticateAccount] };
  void notePortalWebUrl(sql, config.webUrl).catch((err: unknown) =>
    app.log.error({ err }, "the portal's address could not be noted for the console"),
  );
  // Files arrive as they are (any type); JSON keeps its own parser.
  app.addContentTypeParser("*", (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) =>
    done(null, payload),
  );
  const ctx: TicketContext = { sql, store, config, signedIn, ...ticketViews(sql) };

  // ── Opening and listing ────────────────────────────────────────────────
  registerOpening(app, ctx);

  // ── Answering, handling, handing on ────────────────────────────────────
  registerHandling(app, ctx);

  // ── Prepared answers ───────────────────────────────────────────────────
  registerCannedReplies(app, ctx);

  // ── Attachments ────────────────────────────────────────────────────────
  registerTicketUpload(app, ctx);
  registerTicketDownloads(app, ctx);
}

/** Opening a ticket, the list of one's tickets and one ticket. */
function registerOpening(app: FastifyInstance, { sql, signedIn, me, summaries, shown }: TicketContext) {
  app.post("/v1/tickets", signedIn, async (req, reply) => {
    const body = parseBody(CreateTicketRequest, req.body);
    const m = await me(req);
    const { id, messageId } = await ticketCall<{ id: string; messageId: string }>(sql, "ticket_open", m, {
      subject: body.subject,
      category: body.category,
      priority: body.priority,
      body: body.body,
      context: body.context,
    });
    return reply.status(201).send({ ...(await shown(m, id)), messageId });
  });

  app.get("/v1/tickets", signedIn, async (req) => {
    const q = TicketListQuery.parse(req.query);
    const m = await me(req);
    const rows = await ticketCall<ConsoleTicket[]>(sql, "tickets_for", m, q.scope, q.status);
    return { tickets: await summaries(rows) };
  });

  app.get("/v1/tickets/:id", signedIn, async (req) => {
    const { id } = IdParams.parse(req.params);
    return shown(await me(req), id);
  });
}

/** Answers, changes, the assignees, the hand-on to the platform, the rating and the merge. */
function registerHandling(app: FastifyInstance, { sql, signedIn, me, view, shown }: TicketContext) {
  app.post("/v1/tickets/:id/messages", signedIn, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(TicketReplyRequest, req.body);
    const m = await me(req);
    const { messageId } = await ticketCall<{ messageId: string }>(sql, "ticket_reply", m, id, body.body, body.internal);
    return reply.status(201).send({ ...(await shown(m, id)), messageId });
  });

  /**
   * Who may be put on the ticket: the organisation's administrators (the platform's queue is assigned in the
   * console).
   */
  async function assignees(v: ConsoleTicketView): Promise<TicketAssignee[]> {
    return v.queue === "platform"
      ? []
      : sql<TicketAssignee[]>`
          select a.id as account_id, u.name, u.email from users u join accounts a on a.id = u.account_id
          where u.tenant_id = ${v.tenantId} and u.roles && array['global_admin', 'org_admin'] and u.erased_at is null and u.suspended_at is null order by u.name`;
  }

  /** Handlers set status, priority and who is on it; the reporter closes their ticket (or reopens it by answering). */
  app.patch("/v1/tickets/:id", signedIn, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateTicketRequest, req.body);
    const m = await me(req);
    if (body.assigneeAccountId) {
      const v = await view(m, id);
      if (!(await assignees(v)).some((c) => c.accountId === body.assigneeAccountId)) {
        throw new HttpError(400, "not_assignable", "that person doesn't handle this ticket's queue");
      }
    }
    await ticketCall(sql, "ticket_change", m, id, {
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.priority !== undefined ? { priority: body.priority } : {}),
      ...(body.assigneeAccountId !== undefined ? { assigneeAccountId: body.assigneeAccountId } : {}),
    });
    return shown(m, id);
  });

  app.get("/v1/tickets/:id/assignees", signedIn, async (req) => {
    const { id } = IdParams.parse(req.params);
    const v = await view(await me(req), id);
    if (!v.access.handler) throw new HttpError(403, "forbidden", "only those who handle the ticket assign it");
    return { assignees: await assignees(v) };
  });

  /** The organisation's administrators hand a ticket on to the platform; they keep seeing it. */
  app.post("/v1/tickets/:id/escalate", signedIn, async (req) => {
    const { id } = IdParams.parse(req.params);
    const m = await me(req);
    await ticketCall(sql, "ticket_escalate", m, id);
    return shown(m, id);
  });

  /** The reporter rates a solved ticket (again, if they change their mind). */
  app.post("/v1/tickets/:id/rating", signedIn, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RateTicketRequest, req.body);
    const m = await me(req);
    try {
      await ticketCall(sql, "ticket_rate", m, id, body.stars, body.comment ?? "");
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 403) {
        throw new HttpError(409, "not_rateable", "only the person who opened it rates a ticket, once it is solved");
      }
      throw err;
    }
    return shown(m, id);
  });

  /** Merges the ticket into another ticket of the same person in the same queue (the console does it). */
  app.post("/v1/tickets/:id/merge", signedIn, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(MergeTicketRequest, req.body);
    const m = await me(req);
    let into: string;
    try {
      ({ into } = await ticketCall<{ into: string }>(sql, "ticket_merge", m, id, body.into));
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 409) {
        throw new HttpError(
          409,
          "not_mergeable",
          "only another ticket of the same person in the same queue takes this one in",
        );
      }
      throw err;
    }
    return shown(m, into);
  });
}

/** An organisation's prepared answers: the platform's team keeps its own in the admin console. */
function registerCannedReplies(app: FastifyInstance, { sql, signedIn, me }: TicketContext) {
  const Queue = z.object({ queue: z.enum(["organisation", "platform"]) });
  const organisationOnly = (queue: TicketQueue) => {
    if (queue !== "organisation")
      throw new HttpError(403, "forbidden", "the platform's team keeps its answers in the admin console");
  };

  app.get("/v1/ticket-replies", signedIn, async (req) => {
    const { queue } = Queue.parse(req.query);
    organisationOnly(queue);
    return { replies: await ticketCall<TicketCannedReply[]>(sql, "ticket_canned", await me(req), "list", {}) };
  });

  app.post("/v1/ticket-replies", signedIn, async (req, reply) => {
    const body = parseBody(CreateCannedReplyRequest, req.body);
    organisationOnly(body.queue);
    const created = await ticketCall<TicketCannedReply>(sql, "ticket_canned", await me(req), "add", {
      title: body.title,
      body: body.body,
    });
    return reply.status(201).send({ reply: created });
  });

  app.delete("/v1/ticket-replies/:id", signedIn, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { queue } = Queue.parse(req.query);
    organisationOnly(queue);
    await ticketCall(sql, "ticket_canned", await me(req), "delete", { id });
    return reply.status(204).send();
  });
}
