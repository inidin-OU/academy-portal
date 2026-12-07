/** Blocking in the inbox: the caller's blocked people, and blocking or unblocking someone. */
import { z } from "zod";
import { BlockRequest, type BlockedPerson, type Role } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { can } from "../../../auth/plugin.js";
import type { InboxRoutesContext } from "./shared.js";

const UserParams = z.object({ userId: z.uuid() });

/** Registers the list of blocked people, blocking and unblocking, in this order. */
export function registerBlockRoutes(ctx: InboxRoutesContext) {
  const { app, sql, authed } = ctx;

  app.get("/v1/inbox/blocks", authed, async (req): Promise<{ blocked: BlockedPerson[] }> => {
    const user = req.user;
    const blocked = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<BlockedPerson[]>`
      select u.id, u.name from inbox_blocks b join users u on u.id = b.blocked_id where b.blocker_id = ${user.sub} order by u.name
    `,
    );
    return { blocked };
  });

  /**
   * Blocks someone in the organisation: no new conversations from them, their messages hidden. Not the
   * administrators.
   */
  app.post("/v1/inbox/blocks", authed, async (req, reply) => {
    const { userId } = parseBody(BlockRequest, req.body);
    const user = req.user;
    if (userId === user.sub) throw new HttpError(400, "cannot_block", "you can't block yourself");
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [target] = await tx<
        { roles: Role[] }[]
      >`select roles from users where id = ${userId} and erased_at is null`;
      if (!target) throw notFound("person");
      if (can(target, "manageOrg"))
        throw new HttpError(
          409,
          "cannot_block",
          "the organisation's administrators can't be blocked; report their messages instead",
        );
      await tx`insert into inbox_blocks (tenant_id, blocker_id, blocked_id) values (${user.tid}, ${user.sub}, ${userId}) on conflict do nothing`;
    });
    return reply.status(204).send();
  });

  app.delete("/v1/inbox/blocks/:userId", authed, async (req, reply) => {
    const { userId } = UserParams.parse(req.params);
    const user = req.user;
    await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx`delete from inbox_blocks where blocker_id = ${user.sub} and blocked_id = ${userId}`,
    );
    return reply.status(204).send();
  });
}
