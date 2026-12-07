/** The person's side of the messages between the platform's team and anyone on the platform. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  PostMessageRequest,
  ReportMessageRequest,
  topics,
  type PlatformConversationDetail,
  type PlatformConversationSummary,
  type PlatformMessageEvent,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { forbidden, notFound, parseBody } from "../../errors.js";
import { accountIdOf } from "../../auth/accounts.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import { fileTicket } from "../tickets/routes.js";
import type { RealtimeHub } from "../../realtime/hub.js";

const IdParams = z.object({ id: z.uuid() });
const MessageParams = z.object({ id: z.uuid(), messageId: z.uuid() });
const PREVIEW = 140;

interface ConversationRow {
  id: string;
  subject: Buffer;
  accountId: string;
  name: string;
  email: string;
  organisation: string | null;
  lastMessageAt: Date;
  teamReadAt: Date | null;
  personReadAt: Date | null;
  unread: number;
}

/**
 * Messages between the platform's team and anyone on the platform (ADR 0027): the person's side.
 * Only the team starts them, in the admin console (ADR 0264); the person answers in the same
 * conversation. They belong to no organisation, so they are sealed with the platform's key; there
 * is no email, only the unread count in the app. The person's open pages hear of new messages,
 * typing and reading at once over the realtime gateway (their account topic); the text itself is
 * loaded from here.
 */
export async function platformMessageRoutes(
  app: FastifyInstance,
  { sql, kms, mailer, config, hub }: { sql: Sql; kms: PlatformKms; mailer: Mailer; config: Config; hub: RealtimeHub },
) {
  const seal = (text: string) => kms.sealConsoleSecret(text);
  const unseal = (sealed: Buffer) => {
    try {
      return kms.openSecret(sealed);
    } catch {
      return "…";
    }
  };

  /** Tells the person's open pages (on their account topic). */
  const tell = (personAccountId: string, event: PlatformMessageEvent) => {
    void hub
      .publish(topics.account(personAccountId), event)
      .catch((err) => app.log.warn({ err }, "platform message event failed"));
  };

  const signedIn = { preHandler: [app.authenticateAccount] };

  /** The conversations, newest first, with what the given side hasn't read. */
  const rows = (where: ReturnType<Sql>, side: "team" | "person") => sql<ConversationRow[]>`
    select c.id, c.subject, c.account_id, a.name, a.email, t.name as organisation, c.last_message_at, c.team_read_at, c.person_read_at,
      (select count(*)::int from platform_messages m where m.conversation_id = c.id
        and m.from_team = ${side === "person"}
        and m.created_at > coalesce(${side === "team" ? sql`c.team_read_at` : sql`c.person_read_at`}, '-infinity')) as unread
    from platform_conversations c join accounts a on a.id = c.account_id left join tenants t on t.id = a.tenant_id
    where ${where}
    order by c.last_message_at desc
    limit 300
  `;

  const { summaries, detail } = conversationReads(sql, unseal);

  async function post(conversationId: string, authorAccountId: string, fromTeam: boolean, body: string) {
    const [m] = await sql<{ id: string }[]>`
      insert into platform_messages (conversation_id, author_account_id, from_team, body) values (${conversationId}, ${authorAccountId}, ${fromTeam}, ${seal(body)})
      returning id
    `;
    // Writing reads what came before.
    const [c] = await sql<{ accountId: string }[]>`
      update platform_conversations set last_message_at = now(), ${fromTeam ? sql`team_read_at = now()` : sql`person_read_at = now()`}
      where id = ${conversationId}
      returning account_id
    `;
    tell(c!.accountId, { kind: "platform_message", conversationId, fromTeam });
    return m!.id;
  }

  // ── The person written to ──────────────────────────────────────────────

  const mine = async (req: FastifyRequest) => {
    const accountId = await accountIdOf(sql, req.user);
    if (!accountId) throw forbidden();
    return accountId;
  };

  const ctx: MessagesCtx = {
    deps: { sql, mailer, config },
    unseal,
    tell,
    signedIn,
    rows,
    summaries,
    detail,
    post,
    mine,
  };
  registerPersonConversations(app, ctx);
  registerMessageReport(app, ctx);
}

/** What the person's message routes share, built once per registration: sealing, telling, reading, writing. */
interface MessagesCtx {
  deps: { sql: Sql; mailer: Mailer; config: Config };
  unseal: (sealed: Buffer) => string;
  tell: (personAccountId: string, event: PlatformMessageEvent) => void;
  signedIn: { preHandler: FastifyInstance["authenticateAccount"][] };
  rows: (where: ReturnType<Sql>, side: "team" | "person") => Promise<ConversationRow[]>;
  summaries: (list: ConversationRow[]) => Promise<PlatformConversationSummary[]>;
  detail: (c: ConversationRow, canReply: boolean, side: "team" | "person") => Promise<PlatformConversationDetail>;
  post: (conversationId: string, authorAccountId: string, fromTeam: boolean, body: string) => Promise<string>;
  mine: (req: FastifyRequest) => Promise<string>;
}

/** The conversations' summaries and one conversation with its messages, opened with the platform's key. */
function conversationReads(sql: Sql, unseal: (sealed: Buffer) => string) {
  async function summaries(list: ConversationRow[]): Promise<PlatformConversationSummary[]> {
    if (!list.length) return [];
    const last = await sql<
      { conversationId: string; fromTeam: boolean; author: string | null; body: Buffer; createdAt: Date }[]
    >`
      select distinct on (m.conversation_id) m.conversation_id, m.from_team, a.name as author, m.body, m.created_at
      from platform_messages m left join accounts a on a.id = m.author_account_id
      where m.conversation_id in ${sql(list.map((c) => c.id))}
      order by m.conversation_id, m.created_at desc
    `;
    return list.map((c) => {
      const l = last.find((m) => m.conversationId === c.id);
      const body = l ? unseal(l.body) : "";
      return {
        id: c.id,
        subject: unseal(c.subject),
        person: { accountId: c.accountId, name: c.name, email: c.email, organisation: c.organisation },
        lastMessage: l
          ? {
              fromTeam: l.fromTeam,
              author: l.author,
              preview: body.length > PREVIEW ? `${body.slice(0, PREVIEW)}…` : body,
              createdAt: l.createdAt.toISOString(),
            }
          : null,
        lastMessageAt: c.lastMessageAt.toISOString(),
        unread: c.unread,
      };
    });
  }

  async function detail(
    c: ConversationRow,
    canReply: boolean,
    side: "team" | "person",
  ): Promise<PlatformConversationDetail> {
    const [summary] = await summaries([c]);
    const messages = await sql<
      { id: string; fromTeam: boolean; author: string | null; body: Buffer; createdAt: Date }[]
    >`
      select m.id, m.from_team, a.name as author, m.body, m.created_at
      from platform_messages m left join accounts a on a.id = m.author_account_id
      where m.conversation_id = ${c.id} order by m.created_at, m.id limit 1000
    `;
    return {
      ...summary!,
      unread: 0,
      canReply,
      otherReadAt: (side === "team" ? c.personReadAt : c.teamReadAt)?.toISOString() ?? null,
      messages: messages.map((m) => ({
        id: m.id,
        fromTeam: m.fromTeam,
        author: m.author,
        body: unseal(m.body),
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  return { summaries, detail };
}

/** The person's conversations: the list, the unread count, one conversation, and an answer in it. */
function registerPersonConversations(app: FastifyInstance, ctx: MessagesCtx) {
  const { deps, tell, signedIn, rows, summaries, detail, post, mine } = ctx;
  const { sql } = deps;
  app.get("/v1/platform-messages", signedIn, async (req) => ({
    conversations: await summaries(await rows(sql`c.account_id = ${await mine(req)}`, "person")),
  }));

  app.get("/v1/platform-messages/unread", signedIn, async (req) => {
    const accountId = await mine(req);
    const [row] = await sql<{ n: number }[]>`
      select count(*)::int as n from platform_messages m join platform_conversations c on c.id = m.conversation_id
      where c.account_id = ${accountId} and m.from_team and m.created_at > coalesce(c.person_read_at, '-infinity')
    `;
    return { unread: row?.n ?? 0 };
  });

  app.get("/v1/platform-messages/:id", signedIn, async (req) => {
    const { id } = IdParams.parse(req.params);
    const [c] = await rows(sql`c.id = ${id} and c.account_id = ${await mine(req)}`, "person");
    if (!c) throw notFound("conversation");
    const [read] = await sql<
      { at: Date }[]
    >`update platform_conversations set person_read_at = now() where id = ${id} returning person_read_at as at`;
    tell(c.accountId, { kind: "platform_read", conversationId: id, side: "person", at: read!.at.toISOString() });
    return detail(c, true, "person");
  });

  app.post("/v1/platform-messages/:id", signedIn, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(PostMessageRequest, req.body);
    const accountId = await mine(req);
    const [c] = await sql`select 1 from platform_conversations where id = ${id} and account_id = ${accountId}`;
    if (!c) throw notFound("conversation");
    return reply.status(201).send({ id: await post(id, accountId, false, body.body) });
  });
}

/** Reporting a message from the platform's team. */
function registerMessageReport(app: FastifyInstance, ctx: MessagesCtx) {
  const { deps, unseal, signedIn, mine } = ctx;
  const { sql, mailer, config } = deps;
  /** Reports a message from the platform's team: a ticket for the platform's administrators. */
  app.post("/v1/platform-messages/:id/messages/:messageId/report", signedIn, async (req, reply) => {
    const { id, messageId } = MessageParams.parse(req.params);
    const { reason } = parseBody(ReportMessageRequest, req.body);
    const accountId = await mine(req);
    const [m] = await sql<{ author: string | null; body: Buffer; subject: Buffer; createdAt: Date }[]>`
      select a.name as author, m.body, c.subject, m.created_at
      from platform_messages m join platform_conversations c on c.id = m.conversation_id left join accounts a on a.id = m.author_account_id
      where m.id = ${messageId} and c.id = ${id} and c.account_id = ${accountId} and m.from_team
    `;
    if (!m) throw notFound("message");
    const author = m.author ?? "?";
    const quoted = unseal(m.body)
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    const tenantId = req.user.kind === "account" || !req.user.tid ? null : req.user.tid;
    const ticket = await fileTicket(
      { sql, mailer, config, log: app.log },
      {
        tenantId,
        reporterAccountId: accountId,
        reporterUserId: tenantId ? req.user.sub : null,
        reporterName: req.user.name,
        queue: "platform",
        subject: `${author}: ${unseal(m.subject)}`,
        category: "report",
        priority: "high",
        body: [reason, `${author}, ${m.createdAt.toISOString()}:`, quoted].filter(Boolean).join("\n\n"),
        context: { page: `/inbox?p=${id}`, messageId },
      },
    );
    return reply.status(201).send({ ticketId: ticket.id });
  });
}
