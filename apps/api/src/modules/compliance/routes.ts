/**
 * The compliance routes: the audit trail and the data subject rights (exports, erasure, deleting one's account,
 * roles and suspension), registered in this order on one app. The parts live under routes/ and share one context.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuditEntryView } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { requirePermission } from "../../auth/plugin.js";
import { toEntry, verifyChain } from "../../compliance/audit.js";
import type { AdminGuard, ComplianceContext, ComplianceDeps } from "./routes/context.js";
import { registerDataExports, registerErasure } from "./routes/data-rights.js";
import { registerDeletionSweep, registerOwnDeletion } from "./routes/account-deletion.js";
import { registerRoleChange, registerSuspension } from "./routes/people.js";

export type { AccountDeletions } from "./routes/context.js";
export { DELETION_DELAY_MS } from "./routes/account-deletion.js";

declare module "fastify" {
  interface FastifyInstance {
    /** Deletes the accounts whose 48 hours are over (the hourly sweep; tests call it). */
    finishAccountDeletions: (now?: Date) => Promise<number>;
  }
}
const AuditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  before: z.coerce.number().int().min(1).optional(),
});

/** The audit trail of the organisation: its entries, newest first, and the check of its hash chain. */
function registerAuditTrail(app: FastifyInstance, { sql, admins }: ComplianceContext) {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  app.get("/v1/admin/audit", admins, async (req) => {
    const { limit, before } = AuditQuery.parse(req.query);
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx`
      select a.seq, a.actor_id, a.action, a.target, a.details, a.created_at, a.prev_hash, a.hash, u.name as actor_name
      from audit_log a left join users u on u.id = a.actor_id
      where true ${before ? tx`and a.seq < ${before}` : tx``}
      order by a.seq desc
      limit ${limit}
    `,
    );
    // The app or agent a person acted through (ADR 0435), by its name today.
    const clientIds = [
      ...new Set(
        rows
          .map((r) => (r as { details: { client?: unknown } }).details?.client)
          .filter((c): c is string => typeof c === "string" && UUID.test(c)),
      ),
    ];
    const clients = new Map(
      clientIds.length
        ? (
            await sql<
              { id: string; name: string }[]
            >`select id, name from oauth_clients where id = any(${clientIds}::uuid[])`
          ).map((c) => [c.id, c.name])
        : [],
    );
    const entries: AuditEntryView[] = rows.map((r) => {
      const e = toEntry(r as never);
      const client = typeof e.details.client === "string" ? e.details.client : null;
      return {
        seq: e.seq,
        actorId: e.actorId,
        actorName: (r as { actorName: string | null }).actorName,
        action: e.action,
        target: e.target,
        details: e.details,
        createdAt: e.createdAt,
        hash: e.hash,
        through:
          client || typeof e.details.device === "string"
            ? { client: client ? (clients.get(client) ?? null) : null, device: typeof e.details.device === "string" }
            : null,
      };
    });
    return { entries };
  });

  /** Recomputes the tenant's hash chain: proof that no entry was edited, removed or reordered. */
  app.get("/v1/admin/audit/verify", admins, async (req) => {
    const verification = await withTenant(sql, { tenantId: req.user.tid }, (tx) => verifyChain(tx, req.user.tid));
    return { verification };
  });
}

/** Registers the compliance routes on `app`, in this order, with one context built per registration. */
export async function complianceRoutes(
  app: FastifyInstance,
  { sql, redis, collab, keyring, personKeys, identities, store, twoStep, mailer, config, deletions }: ComplianceDeps,
) {
  const admins: AdminGuard = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  // The erasure log's copy outside the database (ADR 0316).
  const erase = { sql, redis, collab, identities, store, keyring, erasureLogFile: config.erasureLogFile, log: app.log };
  const ctx: ComplianceContext = {
    sql,
    redis,
    collab,
    keyring,
    personKeys,
    identities,
    store,
    twoStep,
    mailer,
    config,
    deletions,
    admins,
    erase,
  };

  // ── Audit trail ─────────────────────────────────────────────────────────
  registerAuditTrail(app, ctx);

  // ── Data subject rights (GDPR Art. 15, 17, 20) ──────────────────────────
  registerDataExports(app, ctx);
  registerErasure(app, ctx);
  registerOwnDeletion(app, ctx);
  registerDeletionSweep(app, ctx);
  registerRoleChange(app, ctx);
  registerSuspension(app, ctx);
}
