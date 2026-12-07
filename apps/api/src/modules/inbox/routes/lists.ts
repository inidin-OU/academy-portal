/** The inbox's read-only lists: the caller's conversations, their unread count and the people they may write to. */
import { z } from "zod";
import type { InboxList, InboxPerson } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { conversationRows, fromCatalog, unreadTotal, writable, type InboxRoutesContext } from "./shared.js";

const PeopleQuery = z.object({ q: z.string().trim().max(100).optional() });

/** Registers the conversation list, the unread count and the people search, in this order. */
export function registerInboxListRoutes(ctx: InboxRoutesContext) {
  const { app, sql, authed, summaries } = ctx;

  app.get("/v1/inbox", authed, async (req): Promise<InboxList> => {
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => ({
      conversations: await summaries(tx, user, await conversationRows(tx, user)),
      unread: await unreadTotal(tx, user),
    }));
  });

  app.get("/v1/inbox/unread", authed, async (req): Promise<{ unread: number }> => {
    const user = req.user;
    return { unread: await withTenant(sql, { tenantId: user.tid }, (tx) => unreadTotal(tx, user)) };
  });

  /** People the caller may write to, by name or email (see `writable`). */
  app.get("/v1/inbox/people", authed, async (req): Promise<{ people: InboxPerson[] }> => {
    const { q } = PeopleQuery.parse(req.query);
    const user = req.user;
    const like = `%${(q ?? "").replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const people = await withTenant(
      sql,
      { tenantId: user.tid },
      async (tx) => tx<InboxPerson[]>`
      select u.id, u.name, u.roles from users u
      where u.erased_at is null and u.suspended_at is null and u.id <> ${user.sub} and ${writable(tx, user, await fromCatalog(tx, user.sub))}
        ${q ? tx`and (u.name ilike ${like} or u.email ilike ${like})` : tx``}
      order by u.name
      limit 30
    `,
    );
    return { people };
  });
}
