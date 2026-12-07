/** Writing in the inbox: starting a conversation and replying in one, both refused while the writer is restricted. */
import { PostMessageRequest, StartConversationRequest, type ConversationKind } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../../errors.js";
import { idempotency } from "../../../http/idempotency.js";
import { requireUnrestricted } from "../../../policy/person-rights.js";
import { isStaff } from "../../../auth/plugin.js";
import { accountIdOf } from "../../../auth/accounts.js";
import { addMessage, startConversation } from "../../../inbox/inbox.js";
import { assertMayWrite } from "../../../notices/measures.js";
import { IdParams, fromCatalog, writable, type InboxRoutesContext } from "./shared.js";

/** Registers the route that starts a direct conversation with the people the caller may write to. */
export function registerStartConversationRoute(ctx: InboxRoutesContext) {
  const { app, deps, sql, keyring, authed, after } = ctx;

  app.post("/v1/inbox", authed, async (req, reply) => {
    // Their own messages: not while they restrict communications (ADR 0297).
    await requireUnrestricted(deps.sql, req.user, "communications");
    // Nor while the platform restricts the account (ADR 0332).
    await assertMayWrite(sql, await accountIdOf(sql, req.user));
    const body = parseBody(StartConversationRequest, req.body);
    const user = req.user;
    const recipients = [...new Set(body.recipientIds)].filter((id) => id !== user.sub);
    if (!recipients.length) throw new HttpError(400, "no_recipient", "choose someone to write to");
    const id = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const found = await tx<{ id: string; allowed: boolean }[]>`
        select u.id, ${writable(tx, user, await fromCatalog(tx, user.sub))} as allowed from users u where u.id in ${tx(recipients)} and u.erased_at is null
      `;
      if (found.length !== recipients.length) throw notFound("recipient");
      if (found.some((u) => !u.allowed)) throw forbidden();
      const [blocked] =
        await tx`select 1 from inbox_blocks where blocker_id in ${tx(recipients)} and blocked_id = ${user.sub} limit 1`;
      if (blocked) throw new HttpError(403, "blocked", "someone you are writing to doesn't take messages from you");
      return startConversation(tx, keyring, {
        tenantId: user.tid,
        kind: "direct",
        subject: body.subject,
        createdBy: user.sub,
        memberIds: recipients,
        body: body.body,
      });
    });
    after(user.tid, id, user.sub);
    return reply.status(201).send({ id });
  });
}

/** Registers the reply route; its idempotency guard is built once, here. */
export function registerReplyRoute(ctx: InboxRoutesContext) {
  const { app, deps, sql, keyring, after } = ctx;

  // A reply an offline client sends again after the connection dropped arrives once
  // (Idempotency-Key, ADR 0353, reserved first: ADR 0357).
  const idem = idempotency(sql);
  app.post(
    "/v1/inbox/:id/messages",
    { preHandler: [app.authenticate, idem.preHandler], onSend: idem.onSend },
    async (req, reply) => {
      const { id } = IdParams.parse(req.params);
      // Their own messages: not while they restrict communications (ADR 0297).
      await requireUnrestricted(deps.sql, req.user, "communications");
      await assertMayWrite(sql, await accountIdOf(sql, req.user));
      const body = parseBody(PostMessageRequest, req.body);
      const user = req.user;
      const messageId = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const [c] = await tx<{ kind: ConversationKind }[]>`
        select c.kind from conversations c join conversation_members me on me.conversation_id = c.id and me.user_id = ${user.sub}
        where c.id = ${id}
      `;
        if (!c) throw notFound("conversation");
        if (c.kind === "live" && !isStaff(user)) throw forbidden();
        return addMessage(tx, keyring, { tenantId: user.tid, conversationId: id, authorId: user.sub, body: body.body });
      });
      after(user.tid, id, user.sub);
      return reply.status(201).send({ id: messageId });
    },
  );
}
