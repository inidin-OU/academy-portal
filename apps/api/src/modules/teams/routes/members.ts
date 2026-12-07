/** A team's members: adding people and removing one, with the role the team gives. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { TeamMembersRequest, type Role } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { grantRole, reconcile, withdrawRole } from "../records.js";
import { assertMayChangeRolesOf, detail, IdParams, type TeamContext } from "./shared.js";

const MemberParams = z.object({ id: z.uuid(), userId: z.uuid() });

/** Adding people to a team and removing one: their training rounds follow, and the role the team gives. */
export function registerMembers(app: FastifyInstance, { sql, admins, signOut }: TeamContext) {
  app.post("/v1/teams/:id/members", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { userIds } = parseBody(TeamMembersRequest, req.body);
    const user = req.user;
    const changed: string[] = [];
    const team = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [t] = await tx<{ grantsRole: Role | null }[]>`select grants_role from teams where id = ${id} for update`;
      if (!t) throw notFound("team");
      if (t.grantsRole) await assertMayChangeRolesOf(tx, user, userIds);
      const added = await tx<{ userId: string }[]>`
        insert into team_members (tenant_id, team_id, user_id)
        select ${user.tid}, ${id}, u.id from users u where u.id in ${tx(userIds)} and u.erased_at is null and not u.external
        on conflict do nothing returning user_id
      `;
      for (const m of added) {
        if (
          t.grantsRole &&
          (await grantRole(
            tx,
            { tenantId: user.tid, teamId: id, role: t.grantsRole, userId: m.userId },
            { actorId: user.sub },
          ))
        )
          changed.push(m.userId);
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "team.member_added",
          target: `team:${id}`,
          details: { userId: m.userId },
        });
      }
      await reconcile(tx, user.tid, { teamId: id });
      return detail(tx, id);
    });
    await signOut(changed);
    return { team };
  });

  app.delete("/v1/teams/:id/members/:userId", admins, async (req) => {
    const { id, userId } = MemberParams.parse(req.params);
    const user = req.user;
    let changed = false;
    const team = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [role] = await tx<{ grantsRole: Role | null }[]>`select grants_role from teams where id = ${id}`;
      if (role?.grantsRole) await assertMayChangeRolesOf(tx, user, [userId]);
      const [m] = await tx`delete from team_members where team_id = ${id} and user_id = ${userId} returning user_id`;
      if (!m) throw notFound("team member");
      changed = await withdrawRole(tx, id, userId, { actorId: user.sub });
      await reconcile(tx, user.tid, { userId });
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "team.member_removed",
        target: `team:${id}`,
        details: { userId },
      });
      return detail(tx, id);
    });
    if (changed) await signOut([userId]);
    return { team };
  });
}
