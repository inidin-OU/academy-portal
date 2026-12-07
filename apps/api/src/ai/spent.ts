import type { Tx } from "../db/client.js";
import { tenantPeriodStartSql } from "../time/customer.js";
import { operationPeriod } from "../time/operation.js";
import { inPeriodSql } from "../time/sql.js";
import type { AiScope } from "./scope-tables.js";

/**
 * This month's cost per provider, from the stored prices. The platform's providers (scope null) count the
 * platform's month (ADR 0535, stage 1), an organisation's its own month (stage 2).
 */
export async function spentThisMonth(tx: Tx, ids: string[], scope: AiScope): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const month = scope
    ? tx`created_at >= ${tenantPeriodStartSql(tx, "month", scope)}`
    : inPeriodSql(tx, "created_at", operationPeriod("month"));
  const rows = await tx<{ connectionId: string; eur: number }[]>`
    select connection_id, coalesce(sum(cost_eur), 0)::float8 as eur from ai_usage
    where connection_id = any(${ids}::uuid[]) and ${month}
    group by connection_id
  `;
  return new Map(rows.map((r) => [r.connectionId, r.eur]));
}
