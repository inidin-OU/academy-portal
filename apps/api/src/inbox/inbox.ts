// The inbox: conversations, their members and messages, with live updates to the members' pages.
import type { FastifyBaseLogger } from "fastify";
import {
  isStaff,
  topics,
  type ConversationContext,
  type ConversationKind,
  type InboxEvent,
  type Locale,
  type Role,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { ignorePublishFailure } from "../logging/ignored.js";

export const F_SUBJECT = "conversations.subject";
export const F_BODY = "messages.body";

export interface InboxDeps {
  sql: Sql;
  hub: RealtimeHub;
  keyring: Keyring;
  mailer: Mailer;
  config: Config;
  log?: FastifyBaseLogger;
}

/** Opens a conversation with its members (the author included) and, if given, its first message. */
export async function startConversation(
  tx: Tx,
  keyring: Keyring,
  input: {
    tenantId: string;
    kind: ConversationKind;
    subject: string;
    context?: ConversationContext;
    createdBy: string | null;
    memberIds: string[];
    body?: string;
  },
): Promise<string> {
  const { tenantId } = input;
  const [c] = await tx<{ id: string }[]>`
    insert into conversations (tenant_id, kind, subject, context, created_by)
    values (${tenantId}, ${input.kind}, ${await keyring.encrypt(tx, tenantId, F_SUBJECT, input.subject)},
            ${tx.json((input.context ?? {}) as never)}, ${input.createdBy})
    returning id
  `;
  await addMembers(tx, tenantId, c!.id, [...(input.createdBy ? [input.createdBy] : []), ...input.memberIds]);
  if (input.body && input.createdBy)
    await addMessage(tx, keyring, { tenantId, conversationId: c!.id, authorId: input.createdBy, body: input.body });
  return c!.id;
}

export async function addMembers(tx: Tx, tenantId: string, conversationId: string, userIds: string[]): Promise<void> {
  const unique = [...new Set(userIds)];
  if (!unique.length) return;
  await tx`
    insert into conversation_members ${tx(
      unique.map((userId) => ({ conversationId, tenantId, userId })),
      "conversationId",
      "tenantId",
      "userId",
    )}
    on conflict do nothing
  `;
}

/** Adds a message; for its author the conversation counts as read. */
export async function addMessage(
  tx: Tx,
  keyring: Keyring,
  input: { tenantId: string; conversationId: string; authorId: string; body: string },
): Promise<string> {
  const [m] = await tx<{ id: string }[]>`
    insert into messages (tenant_id, conversation_id, author_id, body)
    values (${input.tenantId}, ${input.conversationId}, ${input.authorId}, ${await keyring.encrypt(tx, input.tenantId, F_BODY, input.body)})
    returning id
  `;
  await tx`update conversations set last_message_at = now() where id = ${input.conversationId}`;
  await tx`update conversation_members set last_read_at = now() where conversation_id = ${input.conversationId} and user_id = ${input.authorId}`;
  return m!.id;
}

/**
 * After a message was committed: tells every member's open tabs, and emails those who read the
 * conversation since its last email (one email per unread stretch, not one per message).
 */
export async function deliver(
  deps: InboxDeps,
  tenantId: string,
  conversationId: string,
  authorId: string | null,
): Promise<void> {
  const { sql, hub, keyring, mailer, config } = deps;
  const { members, toMail, subject, author, organisation } = await withTenant(sql, { tenantId }, async (tx) => {
    const members = await tx<
      { userId: string }[]
    >`select user_id from conversation_members where conversation_id = ${conversationId}`;
    const toMail = await tx<{ email: string; name: string; locale: Locale | null }[]>`
      update conversation_members cm set notified_at = now()
      from users u
      where cm.conversation_id = ${conversationId} and u.id = cm.user_id and u.erased_at is null
        and cm.user_id is distinct from ${authorId}
        and (cm.notified_at is null or (cm.last_read_at is not null and cm.last_read_at >= cm.notified_at))
        -- Someone who blocked the author hears nothing of their messages.
        and not exists (select 1 from inbox_blocks b where b.blocker_id = cm.user_id and b.blocked_id = ${authorId})
        -- Nor someone who restricts communications (ADR 0297): their messages are kept, no email goes.
        and not person_restricts(cm.user_id, 'communications')
      returning u.email, u.name, u.locale
    `;
    const [c] = await tx<{ subject: string; author: string | null; organisation: string }[]>`
      select c.subject, (select name from users where id = ${authorId}) as author, t.name as organisation
      from conversations c join tenants t on t.id = c.tenant_id where c.id = ${conversationId}
    `;
    const subject = c ? await keyring.decryptOr(tx, tenantId, F_SUBJECT, c.subject, "") : "";
    return { members, toMail, subject, author: c?.author ?? null, organisation: c?.organisation ?? "" };
  });
  await Promise.all(
    members.map((m) =>
      hub.publish(topics.user(tenantId, m.userId), { kind: "inbox", conversationId }).catch(ignorePublishFailure),
    ),
  );
  const link = `${config.webUrl}/inbox?c=${conversationId}`;
  for (const u of toMail) {
    try {
      await mailer.send(
        renderMail("message", u.locale, u.email, {
          name: u.name,
          organisation,
          link,
          inviter: author ?? undefined,
          topic: subject,
        }),
      );
    } catch (err) {
      deps.log?.warn({ err }, "inbox email failed");
    }
  }
}

/**
 * Sends the answer to a live-session question to everyone who took part (and the host), in the
 * session's one inbox conversation. Returns the conversation, for `deliver` after commit.
 */
export async function sendLiveAnswer(
  tx: Tx,
  keyring: Keyring,
  input: {
    tenantId: string;
    session: { id: string; title: string; hostId: string; courseId: string | null };
    authorId: string;
    question: string;
    answer: string;
  },
): Promise<string> {
  const { tenantId, session } = input;
  await tx`select pg_advisory_xact_lock(hashtext(${`live-inbox:${session.id}`}))`;
  const [existing] = await tx<
    { id: string }[]
  >`select id from conversations where kind = 'live' and context->>'sessionId' = ${session.id}`;
  const conversationId =
    existing?.id ??
    (await startConversation(tx, keyring, {
      tenantId,
      kind: "live",
      subject: session.title,
      context: {
        sessionId: session.id,
        sessionTitle: session.title,
        ...(session.courseId && { courseId: session.courseId }),
      },
      createdBy: session.hostId,
      memberIds: [],
    }));
  // Everyone who joined or asked, also those who joined after an earlier answer.
  const people = await tx<{ userId: string }[]>`
    select user_id from live_participants where session_id = ${session.id}
    union select author_id from live_questions where session_id = ${session.id} and author_id is not null
  `;
  await addMembers(tx, tenantId, conversationId, [session.hostId, input.authorId, ...people.map((p) => p.userId)]);
  await addMessage(tx, keyring, {
    tenantId,
    conversationId,
    authorId: input.authorId,
    body: `❓ ${input.question}\n\n${input.answer}`,
  });
  return conversationId;
}

// ── Typing and read, for every participant (ADR 0424) ─────────────────────

/**
 * When the other members of a conversation last opened it, as `viewer` may see it: not those who
 * blocked the viewer (they hear nothing of the viewer either), and in a live session's
 * conversation only its staff, for its staff (learners there see the staff only, and can't write).
 */
export async function readBy(
  tx: Tx,
  conversationId: string,
  kind: ConversationKind,
  viewer: { id: string; roles: Role[] },
): Promise<{ userId: string; at: string }[]> {
  if (kind === "live" && !isStaff(viewer)) return [];
  const rows = await tx<{ userId: string; roles: Role[]; lastReadAt: Date }[]>`
    select cm.user_id, u.roles, cm.last_read_at
    from conversation_members cm join users u on u.id = cm.user_id
    where cm.conversation_id = ${conversationId} and cm.user_id <> ${viewer.id} and cm.last_read_at is not null
      and not exists (select 1 from inbox_blocks b where b.blocker_id = cm.user_id and b.blocked_id = ${viewer.id})
    order by cm.last_read_at
  `;
  return rows
    .filter((r) => kind !== "live" || isStaff(r))
    .map((r) => ({ userId: r.userId, at: r.lastReadAt.toISOString() }));
}

/**
 * The other members who hear what `actor` does in a conversation (typing, reading): the same ones
 * as `readBy` sees it from their side. Typing is passed on in direct and question conversations
 * only: a live session's conversation is one answer to everyone who took part.
 */
export async function audienceOf(
  tx: Tx,
  conversationId: string,
  actor: { id: string; roles: Role[] },
  what: "typing" | "read",
): Promise<string[]> {
  const [c] = await tx<{ kind: ConversationKind }[]>`
    select c.kind from conversations c join conversation_members me on me.conversation_id = c.id and me.user_id = ${actor.id}
    where c.id = ${conversationId}
  `;
  if (!c) return [];
  if (c.kind === "live" && (what === "typing" || !isStaff(actor))) return [];
  const rows = await tx<{ userId: string; roles: Role[] }[]>`
    select cm.user_id, u.roles from conversation_members cm join users u on u.id = cm.user_id
    where cm.conversation_id = ${conversationId} and cm.user_id <> ${actor.id} and u.erased_at is null
      -- Someone the actor blocked doesn't see them read (see readBy); someone who blocked the actor doesn't see them type.
      and not exists (select 1 from inbox_blocks b where b.blocker_id = ${what === "read" ? actor.id : tx`cm.user_id`} and b.blocked_id = ${what === "read" ? tx`cm.user_id` : actor.id})
  `;
  return rows.filter((r) => c.kind !== "live" || isStaff(r)).map((r) => r.userId);
}

/** Tells the given members' open pages (their own user topics). */
export function tellMembers(
  hub: RealtimeHub,
  tenantId: string,
  userIds: string[],
  event: InboxEvent,
): Promise<unknown> {
  return Promise.all(userIds.map((u) => hub.publish(topics.user(tenantId, u), event).catch(ignorePublishFailure)));
}
