import type { FastifyInstance } from "fastify";
import type { OrgLabUsage } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { requirePermission } from "../../auth/plugin.js";
import { labNodes, labPoolStats } from "../../labs/stats.js";

/**
 * An organisation's administrators see their own lab use (ADR 0189). The platform's view of every
 * node and pool is in the admin console (ADR 0264).
 */
export async function labNodeStatsRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  /** Administration → Plan & usage: the organisation's lab use this month, and its own pool's nodes. */
  app.get("/v1/admin/lab-usage", { preHandler: [app.authenticate, requirePermission("manageOrg")] }, async (req) => {
    const tenant = req.user.tid;
    const [own] = await sql<
      { name: string }[]
    >`select t.name from lab_nodes n join tenants t on t.id = n.tenant_id where n.tenant_id = ${tenant} and n.status <> 'removed' limit 1`;
    const [org] = await sql<{ name: string }[]>`select name from tenants where id = ${tenant}`;
    const pool = own ? tenant : null;
    const usage: OrgLabUsage = {
      ownPool: !!own,
      // In the shared pool only the organisation's own sessions count; its own pool is all its.
      usage: {
        pool: { id: tenant, name: org?.name ?? "" },
        ...(await labPoolStats(sql, own ? { pool } : { pool: null, tenant })),
      },
      nodes: own ? await labNodes(sql, { pool }) : [],
    };
    return usage;
  });
}
