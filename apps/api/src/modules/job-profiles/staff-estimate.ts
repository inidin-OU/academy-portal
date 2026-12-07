import type { FastifyInstance } from "fastify";
import { SaveStaffEstimateRequest, type StaffEstimateState, type StaffEstimateView } from "@academy/contracts";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";

/**
 * The learning estimate for staff, switched per organisation (ADR 0328; ADR 0291, question 6).
 * `staff_p_mastery` (ADR 0272) is what others see of a person's learning: administrators and HR in
 * the skill matrix, managers for their people, trainers as the average in a course's analytics, and
 * the organisation in its exports. On by default, but shown only once an administrator or HR
 * confirmed that the organisation doesn't use it to evaluate its people's performance (EU AI Act
 * Annex III No. 4(b)). Off, or not yet confirmed, it is withheld from all of them; the person keeps
 * seeing their own, and the adaptive path still uses it.
 */
export async function staffEstimateState(tx: Sql | Tx, tenantId: string): Promise<StaffEstimateState> {
  const [t] = await tx<{ on: boolean; confirmed: boolean }[]>`
    select staff_estimate_on as on, staff_estimate_confirmed_at is not null as confirmed from tenants where id = ${tenantId}`;
  if (!t) return "off";
  return !t.on ? "off" : t.confirmed ? "shown" : "unconfirmed";
}

/**
 * Whether this session may decide: an administrator of the organisation or HR, in a session of
 * their own (not an access token), with administration not paused for want of a second step.
 */
export const mayDecide = (user: Claims, paused: boolean) =>
  !user.via && !paused && (can(user, "manageOrg") || can(user, "manageHr"));

/** What stands in for the estimate in the organisation's exports while it is off or unconfirmed. */
export const STAFF_ESTIMATE_OFF =
  "not available: the organisation doesn't show staff the learning estimate (switched off, or its purpose not confirmed yet)";

export async function staffEstimateRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const deciders = { preHandler: [app.authenticate, requirePermission("manageOrg", "manageHr")] };

  async function view(tenantId: string): Promise<StaffEstimateView> {
    return withTenant(sql, { tenantId }, async (tx) => {
      const [t] = await tx<{ on: boolean; at: Date | null; byName: string | null }[]>`
        select t.staff_estimate_on as on, t.staff_estimate_confirmed_at as at, case when u.erased_at is null then u.name end as by_name
        from tenants t left join users u on u.id = t.staff_estimate_confirmed_by where t.id = ${tenantId}`;
      const on = t?.on ?? false;
      return {
        enabled: on,
        state: !on ? "off" : t?.at ? "shown" : "unconfirmed",
        confirmation: t?.at ? { at: t.at.toISOString(), byName: t.byName ?? null } : null,
      };
    });
  }

  app.get("/v1/admin/staff-estimate", deciders, async (req) => view(req.user.tid));

  /**
   * The organisation's decision as deployer: in the portal, never with an access token. Switching on
   * (or using it the first time) needs the confirmation; each change goes to the audit log.
   */
  app.put("/v1/admin/staff-estimate", deciders, async (req): Promise<StaffEstimateView> => {
    if (req.user.via) throw forbidden();
    const { enabled, notForPerformanceEvaluation } = parseBody(SaveStaffEstimateRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const before = await view(tenantId);
    if (enabled && before.state === "shown") return before;
    if (!enabled && !before.enabled) return before;
    if (enabled && !notForPerformanceEvaluation)
      throw new HttpError(
        422,
        "staff_estimate_confirmation_required",
        "confirm that your organisation doesn't use the learning estimate to evaluate its people's performance",
      );
    await withTenant(sql, { tenantId }, async (tx) => {
      // Off clears the confirmation: on again needs a new one.
      await tx`update tenants set staff_estimate_on = ${enabled},
        staff_estimate_confirmed_at = case when ${enabled} then now() end,
        staff_estimate_confirmed_by = case when ${enabled} then ${actorId}::uuid end
        where id = ${tenantId}`;
      await audit(tx, {
        tenantId,
        actorId,
        action: enabled ? "staff_estimate.confirmed" : "staff_estimate.switched_off",
        target: `tenant:${tenantId}`,
        details: enabled
          ? { enabled: true, notForPerformanceEvaluation: true, wasOn: before.enabled }
          : { enabled: false },
      });
    });
    return view(tenantId);
  });
}
