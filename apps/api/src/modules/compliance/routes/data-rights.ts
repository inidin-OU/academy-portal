/** The data subject rights an administrator or the person exercises: the exports and an administrator's erasure. */
import type { FastifyInstance } from "fastify";
import { mayChangeRoles, type Role } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { rolesNotYours } from "../../../auth/plugin.js";
import { accountIdOf } from "../../../auth/accounts.js";
import { accountExport } from "../../../compliance/account-export.js";
import { audit } from "../../../compliance/audit.js";
import { companionExport, exportUserData } from "../../../compliance/privacy.js";
import { companionAccountOf, findCompanionRecord } from "../../../companion/home.js";
import { coursesElsewhere } from "../../../companion/courses.js";
import { dropAccountIfUnused, eraseMembership } from "../../../compliance/erase.js";
import { IdParams, type ComplianceContext } from "./context.js";

/** The person's own export (GDPR Art. 15, 20) and an administrator's export of a person in the organisation. */
export function registerDataExports(app: FastifyInstance, { sql, keyring, personKeys, admins }: ComplianceContext) {
  app.get("/v1/me/export", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    const user = req.user;
    // As the person: their conversations with the companion come only with their own export (ADR 0138).
    const data: Record<string, unknown> =
      user.kind === "account"
        ? {}
        : await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
            const out = await exportUserData(tx, user.tid, user.sub, keyring, personKeys);
            await audit(tx, {
              tenantId: user.tid,
              actorId: user.sub,
              action: "data.exported",
              target: `user:${user.sub}`,
            });
            return out;
          });
    // A free learner's companion is the platform's, one memory for every session (ADR 0352): it comes
    // with each of their own exports, from the account's own session too, read as its record.
    const platformAccount = await companionAccountOf(sql, user);
    const home = platformAccount ? await findCompanionRecord(sql, platformAccount) : null;
    if (home && home.userId !== user.sub) {
      data.platformCompanion = await withTenant(sql, { tenantId: home.tenantId, userId: home.userId }, async (tx) => {
        const out = await companionExport(tx, personKeys, home.tenantId, home.userId, (ids) =>
          coursesElsewhere(sql, platformAccount!, ids),
        );
        const [p] =
          await tx`select level, interests, background, updated_at from learner_profiles where user_id = ${home.userId}`;
        await audit(tx, {
          tenantId: home.tenantId,
          actorId: home.userId,
          action: "data.exported",
          target: `user:${home.userId}`,
        });
        return { ...out, learnerProfile: p ?? null };
      });
    }
    // The account's own part (compliance/account-export.ts): its contract texts, time zones, paired devices and the
    // learning app's synced vault; memberships' devices come with each membership's part above.
    const accountId = await accountIdOf(sql, user);
    if (accountId) Object.assign(data, await accountExport(sql, accountId));
    return reply
      .header("cache-control", "no-store")
      .header("content-disposition", `attachment; filename="academy-export-${user.sub.slice(0, 8)}.json"`)
      .send(data);
  });

  app.get("/v1/admin/users/:id/export", admins, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const data = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [target] = await tx<{ roles: Role[] }[]>`select roles from users where id = ${id}`;
      if (!target) throw notFound("user");
      if (!mayChangeRoles(user, target.roles, target.roles)) throw rolesNotYours();
      const out = await exportUserData(tx, user.tid, id, keyring);
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "data.exported", target: `user:${id}` });
      return out;
    });
    return reply.header("cache-control", "no-store").send(data);
  });
}

/** An administrator erases a person of the organisation (GDPR Art. 17). */
export function registerErasure(app: FastifyInstance, { sql, admins, erase }: ComplianceContext) {
  /** Erasure workflow: deletes the person's data everywhere, pseudonymises the account, revokes their sessions. */
  app.delete("/v1/admin/users/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    if (id === user.sub) throw new HttpError(400, "erase_self", "ask another administrator to erase your account");
    // The person behind the membership: their account goes too when nothing else needs it.
    const [owner] = await sql<
      { accountId: string | null; roles: Role[] }[]
    >`select account_id, roles from users where id = ${id} and tenant_id = ${user.tid}`;
    if (!owner) throw notFound("user");
    if (!mayChangeRoles(user, owner.roles, owner.roles)) throw rolesNotYours();
    const result = await eraseMembership(erase, user.tid, id, { id: user.sub });
    if (owner.accountId) await dropAccountIfUnused(erase, owner.accountId);
    return { erasure: result };
  });
}
