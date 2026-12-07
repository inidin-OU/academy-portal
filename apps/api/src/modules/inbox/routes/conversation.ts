/** One conversation as the caller opens it: its messages, who blocked whom, and the read receipt it sends. */
import type { ConversationDetail, Role } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { notFound } from "../../../errors.js";
import { audienceOf, F_BODY, readBy, tellMembers } from "../../../inbox/inbox.js";
import { IdParams, conversationRows, notBlocked, type InboxRoutesContext } from "./shared.js";

/** Registers the route that opens a conversation and marks it read. */
export function registerConversationRoute(ctx: InboxRoutesContext) {
  const { app, deps, sql, keyring, authed, summaries } = ctx;

  /** One conversation with its messages; opening it marks it read. */
  app.get("/v1/inbox/:id", authed, async (req): Promise<ConversationDetail> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    let seen: { at: string; to: string[] } | undefined;
    const detail = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [row] = await conversationRows(tx, user, id);
      if (!row) throw notFound("conversation");
      const [summary] = await summaries(tx, user, [row]);
      const messages = await tx<
        {
          id: string;
          authorId: string | null;
          authorName: string | null;
          authorRoles: Role[] | null;
          body: string;
          createdAt: Date;
        }[]
      >`
        select m.id, m.author_id, u.name as author_name, u.roles as author_roles, m.body, m.created_at
        from messages m left join users u on u.id = m.author_id
        where m.conversation_id = ${id} and ${notBlocked(tx, user.sub)}
        order by m.created_at, m.id
        limit 1000
      `;
      const blocked = await tx<{ blockedId: string }[]>`
        select b.blocked_id from inbox_blocks b join conversation_members cm on cm.user_id = b.blocked_id and cm.conversation_id = ${id}
        where b.blocker_id = ${user.sub}
      `;
      const [read] = await tx<{ at: Date }[]>`
        update conversation_members set last_read_at = now() where conversation_id = ${id} and user_id = ${user.sub} returning last_read_at as at`;
      // The others see it was read (ADR 0424): those who may, told after the commit. Only when there
      // was something new to read: opening it again changes nothing they see, and pages (or the
      // learning app) that load on every event don't set each other off.
      if (row.unread > 0)
        seen = {
          at: read!.at.toISOString(),
          to: await audienceOf(tx, id, { id: user.sub, roles: user.roles }, "read"),
        };
      return {
        ...summary!,
        readBy: await readBy(tx, id, row.kind, { id: user.sub, roles: user.roles }),
        messages: await Promise.all(
          messages.map(async (m) => ({
            id: m.id,
            author:
              m.authorId && m.authorName && m.authorRoles
                ? { id: m.authorId, name: m.authorName, roles: m.authorRoles }
                : null,
            body: await keyring.decryptOr(tx, user.tid, F_BODY, m.body, "[encrypted; key unavailable]"),
            createdAt: m.createdAt.toISOString(),
          })),
        ),
        blocked: blocked.map((b) => b.blockedId),
      };
    });
    if (seen?.to.length)
      void tellMembers(deps.hub, user.tid, seen.to, {
        kind: "inbox_read",
        conversationId: id,
        userId: user.sub,
        at: seen.at,
      });
    return { ...detail, unread: 0 };
  });
}
