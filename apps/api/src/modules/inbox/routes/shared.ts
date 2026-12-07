/** What every part of the inbox routes shares: the context built at registration and the inbox's SQL helpers. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ConversationContext, ConversationKind, ConversationSummary, InboxPerson } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { isStaff, type Claims } from "../../../auth/plugin.js";
import { deliver, F_BODY, F_SUBJECT, type InboxDeps } from "../../../inbox/inbox.js";

/** The route parameter of a conversation, a message or a learning object. */
export const IdParams = z.object({ id: z.uuid() });

const PREVIEW = 140;

interface ConversationRow {
  id: string;
  kind: ConversationKind;
  subject: string;
  context: ConversationContext;
  lastMessageAt: Date;
  unread: number;
}

/** Learners write to other learners they share an active course or a class with. */
const mates = (tx: Tx, me: string) => tx`
    select e2.user_id from course_enrollments e1 join course_enrollments e2 on e2.course_id = e1.course_id
    where e1.user_id = ${me} and e1.status = 'active' and e2.status = 'active'
    union
    select c2.user_id from class_members c1 join class_members c2 on c2.class_id = c1.class_id where c1.user_id = ${me}
  `;
/**
 * The trainers of what someone learns: the authors of their active courses, the teachers of their
 * classes, and the hosts of live sessions they are registered for.
 */
const trainers = (tx: Tx, me: string) => tx`
    select c.created_by from course_enrollments e join courses c on c.id = e.course_id where e.user_id = ${me} and e.status = 'active'
    union
    select t.user_id from class_members l join class_members t on t.class_id = l.class_id and t.role = 'teacher' where l.user_id = ${me}
    union
    select s.host_id from live_registrations r join live_sessions s on s.id = r.session_id where r.user_id = ${me} and r.status = 'active'
  `;
/**
 * Whether the caller learns from the organisation's public catalog (ADR 0023) rather than being one of its own
 * people.
 */
export const fromCatalog = async (tx: Tx, me: string) =>
  (await tx<{ external: boolean }[]>`select external from users where id = ${me}`)[0]?.external ?? false;
/**
 * Who the caller may write to, as a condition on `users u` (see the comment on `inboxRoutes`); `catalog`
 * from `fromCatalog`. (Not async: a fragment returned from a promise would run as a query.)
 */
export const writable = (tx: Tx, user: Claims, catalog: boolean) =>
  isStaff(user)
    ? tx`true`
    : catalog
      ? tx`(u.id in (${trainers(tx, user.sub)}) or u.id in (${mates(tx, user.sub)}))`
      : tx`(not u.external or u.id in (${mates(tx, user.sub)}))`;

/** Messages by people the caller blocked stay out of their inbox. */
export const notBlocked = (tx: Tx, me: string) =>
  tx`not exists (select 1 from inbox_blocks b where b.blocker_id = ${me} and b.blocked_id = m.author_id)`;

/** The caller's conversations, newest first, with their unread counts; with `id`, only that one. */
export const conversationRows = (tx: Tx, user: Claims, id?: string) => tx<ConversationRow[]>`
    select c.id, c.kind, c.subject, c.context, c.last_message_at,
      (select count(*)::int from messages m
        where m.conversation_id = c.id and m.author_id is distinct from ${user.sub}
          and (me.last_read_at is null or m.created_at > me.last_read_at) and ${notBlocked(tx, user.sub)}) as unread
    from conversations c join conversation_members me on me.conversation_id = c.id and me.user_id = ${user.sub}
    ${id ? tx`where c.id = ${id}` : tx``}
    order by c.last_message_at desc
    limit 200
  `;

/** How many messages from others the caller has not read yet, over all their conversations. */
export const unreadTotal = async (tx: Tx, user: Claims) => {
  const [row] = await tx<{ n: number }[]>`
      select count(*)::int as n from messages m
      join conversation_members me on me.conversation_id = m.conversation_id and me.user_id = ${user.sub}
      where m.author_id is distinct from ${user.sub} and (me.last_read_at is null or m.created_at > me.last_read_at)
        and ${notBlocked(tx, user.sub)}
    `;
  return row?.n ?? 0;
};

/**
 * Built once per registration: the dependencies, the signed-in route options every route reuses, the
 * delivery after a new message and the conversation summaries (they decrypt with the keyring).
 */
export function inboxRoutesContext(app: FastifyInstance, deps: InboxDeps) {
  const { sql, keyring } = deps;
  const authed = { preHandler: [app.authenticate] };
  const after = (tenantId: string, conversationId: string, authorId: string) =>
    void deliver({ ...deps, log: app.log }, tenantId, conversationId, authorId).catch((err) =>
      app.log.error({ err }, "inbox delivery failed"),
    );

  async function summaries(tx: Tx, user: Claims, rows: ConversationRow[]): Promise<ConversationSummary[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const members = await tx<(InboxPerson & { conversationId: string })[]>`
      select cm.conversation_id, u.id, u.name, u.roles
      from conversation_members cm join users u on u.id = cm.user_id
      where cm.conversation_id in ${tx(ids)} and cm.user_id <> ${user.sub}
      order by u.name
    `;
    const last = await tx<{ conversationId: string; author: string | null; body: string; createdAt: Date }[]>`
      select distinct on (m.conversation_id) m.conversation_id, u.name as author, m.body, m.created_at
      from messages m left join users u on u.id = m.author_id
      where m.conversation_id in ${tx(ids)} and ${notBlocked(tx, user.sub)}
      order by m.conversation_id, m.created_at desc
    `;
    const staff = isStaff(user);
    return Promise.all(
      rows.map(async (r): Promise<ConversationSummary> => {
        const l = last.find((m) => m.conversationId === r.id);
        const body = l ? await keyring.decryptOr(tx, user.tid, F_BODY, l.body, "…") : "";
        return {
          id: r.id,
          kind: r.kind,
          subject: await keyring.decryptOr(tx, user.tid, F_SUBJECT, r.subject, "…"),
          context: r.context,
          members: members
            .filter((m) => m.conversationId === r.id && (staff || r.kind !== "live" || isStaff(m)))
            .map(({ id, name, roles }) => ({ id, name, roles })),
          lastMessage: l
            ? {
                author: l.author,
                preview: body.length > PREVIEW ? `${body.slice(0, PREVIEW)}…` : body,
                createdAt: l.createdAt.toISOString(),
              }
            : null,
          lastMessageAt: r.lastMessageAt.toISOString(),
          unread: r.unread,
          canReply: staff || r.kind !== "live",
        };
      }),
    );
  }

  return { app, deps, sql, keyring, authed, after, summaries };
}

/** What each group of inbox routes is registered with. */
export type InboxRoutesContext = ReturnType<typeof inboxRoutesContext>;
