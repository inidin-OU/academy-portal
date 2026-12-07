/** An administrator changes a person's roles or suspends their membership, and lets them in again. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { can, ChangeRoleRequest, mayChangeRoles, type Role } from "@academy/contracts";
import { isAccountScopeViolation, withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { appendEvent } from "../../../events/outbox.js";
import { revokeTokens, rolesNotYours } from "../../../auth/plugin.js";
import { audit } from "../../../compliance/audit.js";
import { lastAdmin } from "../../../compliance/erase.js";
import { applySessions, setMembershipActive } from "../../identity/membership.js";
import { IdParams, type ComplianceContext } from "./context.js";

const SuspensionRequest = z.object({ suspended: z.boolean(), reason: z.string().trim().max(500).optional() });

/** A person's roles: the tokens that carry the old ones end. */
export function registerRoleChange(app: FastifyInstance, { sql, redis, admins }: ComplianceContext) {
  app.patch("/v1/users/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { roles } = parseBody(ChangeRoleRequest, req.body);
    const user = req.user;
    const changed = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [target] = await tx<
        { roles: Role[]; erasedAt: Date | null }[]
      >`select roles, erased_at from users where id = ${id} for update`;
      if (!target || target.erasedAt) throw notFound("user");
      if (target.roles.join() === roles.join()) return false;
      if (!mayChangeRoles(user, target.roles, roles)) throw rolesNotYours();
      await tx`update users set roles = ${roles} where id = ${id}`;
      const from = target.roles.join(),
        to = roles.join();
      // A start password never used goes when the person stops being an administrator: an
      // address of the company's sign-in gets one only as an administrator (POST /v1/users).
      if (can({ roles: target.roles }, "manageOrg") && !can({ roles }, "manageOrg")) {
        await tx`reset role`;
        const dropped = await tx`update accounts set password_hash = null, password_change_required = false
          where id = (select account_id from users where id = ${id}) and tenant_id = ${user.tid} and password_change_required`;
        if (dropped.count)
          await audit(tx, {
            tenantId: user.tid,
            actorId: user.sub,
            action: "user.start_password_dropped",
            target: `user:${id}`,
            details: { reason: "role_removed" },
          });
      }
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "user.role_changed",
        target: `user:${id}`,
        details: { from, to },
      });
      await appendEvent(tx, user.tid, "user.role_changed", { userId: id, from, to }, `users/${id}`);
      return true;
    })
      .catch((err: unknown) => {
        // A learner from the public catalog learns with their platform account (ADR 0023): staff need an account of
        // the organisation's own.
        if (isAccountScopeViolation(err))
          throw new HttpError(
            409,
            "external_learner",
            "this learner booked through your catalog: invite them with an account of your organisation for other roles",
          );
        throw err;
      })
      .catch(lastAdmin);
    // Tokens carry the roles: the person signs in again to pick up the new ones (admins may change their own too).
    if (changed) await revokeTokens(redis, id);
    return { ok: true, changed };
  });
}

/** Suspending a person's membership, and letting them in again. */
export function registerSuspension(app: FastifyInstance, { sql, redis, admins }: ComplianceContext) {
  /**
   * An administrator suspends a person for a while, or lets them in again: their
   * sessions end, sign-in and app tokens are refused, open trainings drop, as when SCIM or HR suspend.
   * Not oneself, not someone with roles beyond one's own, not the last active global administrator.
   */
  app.put("/v1/admin/users/:id/suspension", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { suspended, reason } = parseBody(SuspensionRequest, req.body);
    const user = req.user;
    if (id === user.sub)
      throw new HttpError(400, "suspend_self", "ask another administrator to suspend your membership");
    const changed = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [target] = await tx<
        { roles: Role[]; erasedAt: Date | null; external: boolean }[]
      >`select roles, erased_at, external from users where id = ${id} for update`;
      if (!target || target.erasedAt) throw notFound("user");
      if (target.external)
        throw new HttpError(
          409,
          "external_learner",
          "this learner booked through your catalog with their platform account; the platform's team handles that account",
        );
      if (!mayChangeRoles(user, target.roles, target.roles)) throw rolesNotYours();
      if (suspended && target.roles.includes("global_admin")) {
        const [other] =
          await tx`select 1 from users where id <> ${id} and 'global_admin' = any(roles) and erased_at is null and suspended_at is null limit 1`;
        if (!other)
          throw new HttpError(409, "last_admin", "the organisation needs another active global administrator first");
      }
      return setMembershipActive(
        tx,
        { tenantId: user.tid, userId: user.sub, details: { via: "admin", ...(reason ? { reason } : {}) } },
        id,
        !suspended,
      );
    });
    await applySessions(redis, id, changed);
    return { ok: true, changed: changed !== null };
  });
}
