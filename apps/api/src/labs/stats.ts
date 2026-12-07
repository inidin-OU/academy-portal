import type { LabNodeView, LabPoolStats } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { tenantPeriod } from "../time/customer.js";
import { operationPeriod } from "../time/operation.js";
import type { Period } from "../time/calendar.js";
import { NODE_FRESH_SECONDS } from "./nodes.js";

/**
 * Statistics and alarms of the lab nodes (ADR 0189). Each heartbeat leaves the minute's values
 * (labs/nodes.ts); here they are condensed into hours, read for the views, and checked for alarms.
 */

const MINUTES_KEPT = "7 days";
const HOURS_KEPT = "13 months";

/**
 * "This month" of a pool (ADR 0535): an organisation's own pool, or its sessions in the shared one, count in its own
 * month (stage 2, the month of its plan page); the shared pool as a whole is the platform's (stage 1).
 */
const monthOf = (sql: Sql, tenantId: string | null | undefined): Promise<Period> =>
  tenantId ? tenantPeriod(sql, tenantId, "month") : Promise.resolve(operationPeriod("month"));

const pct = (used: number, total: number) => (total > 0 ? Math.round((1000 * used) / total) / 10 : null);

/** Condenses finished hours (those of the last two days, so a late run catches up) and drops what is past keeping. */
export async function rollUpLabStats(sql: Sql): Promise<void> {
  // zone: operation – whole hours of the nodes' own minutes: the platform's statistics, an hour is the same everywhere.
  await sql`
    insert into lab_node_hours (node_id, hour, minutes, load1_avg, load1_max, mem_used_pct_avg, mem_used_pct_max, disk_used_pct_max, sessions_avg, sessions_max, running_max)
    select node_id, date_trunc('hour', minute) as hour, count(*)::int,
      avg(load1), max(load1),
      avg(100.0 * (mem_total_mb - mem_free_mb) / nullif(mem_total_mb, 0)), max(100.0 * (mem_total_mb - mem_free_mb) / nullif(mem_total_mb, 0)),
      max(100.0 * (disk_total_mb - disk_free_mb) / nullif(disk_total_mb, 0)),
      avg(sessions), max(sessions), max(running)
    from lab_node_minutes
    -- zone: operation – whole hours (above)
    where minute >= date_trunc('hour', now()) - interval '2 days' and minute < date_trunc('hour', now())
    -- zone: operation – whole hours (above)
    group by node_id, date_trunc('hour', minute)
    on conflict (node_id, hour) do update set minutes = excluded.minutes, load1_avg = excluded.load1_avg, load1_max = excluded.load1_max,
      mem_used_pct_avg = excluded.mem_used_pct_avg, mem_used_pct_max = excluded.mem_used_pct_max, disk_used_pct_max = excluded.disk_used_pct_max,
      sessions_avg = excluded.sessions_avg, sessions_max = excluded.sessions_max, running_max = excluded.running_max
  `;
  await sql`delete from lab_node_minutes where minute < now() - ${MINUTES_KEPT}::interval`;
  await sql`delete from lab_node_hours where hour < now() - ${HOURS_KEPT}::interval`;
  await sql`delete from lab_start_refusals where at < now() - ${HOURS_KEPT}::interval`;
}

interface NodeRow {
  id: string;
  name: string;
  tenantId: string | null;
  poolName: string | null;
  status: LabNodeView["status"];
  lastSeenAt: Date | null;
  version: string | null;
  languages: string[];
  images: string[];
  capacity: {
    cpus?: number;
    load1?: number;
    memTotalMb?: number;
    memFreeMb?: number;
    diskTotalMb?: number;
    diskFreeMb?: number;
    sessions?: number;
    running?: number;
    slots?: number;
    uptimeSeconds?: number;
  } | null;
  createdAt: Date;
  monthStart: Date;
  minutesThisMonth: number;
  tunnelIp: string | null;
}

/** The nodes with their last values and this month's availability; all of them, or one pool's (`pool` null: the shared one). */
export async function labNodes(sql: Sql, only?: { pool: string | null }): Promise<LabNodeView[]> {
  const month = (await monthOf(sql, only?.pool)).start;
  const rows = await sql<NodeRow[]>`
    select n.id, n.name, n.tenant_id, t.name as pool_name, n.status, n.last_seen_at, n.version, n.languages, n.images, n.capacity, n.created_at, host(n.tunnel_ip) as tunnel_ip,
      ${month}::timestamptz as month_start,
      -- zone: operation – the current whole hour; the month's start is the pool's (monthOf)
      coalesce((select sum(h.minutes) from lab_node_hours h where h.node_id = n.id and h.hour >= ${month}::timestamptz and h.hour < date_trunc('hour', now())), 0)::int
        -- zone: operation – the current whole hour (above)
        + (select count(*) from lab_node_minutes m where m.node_id = n.id and m.minute >= greatest(date_trunc('hour', now()), ${month}::timestamptz))::int as minutes_this_month
    from lab_nodes n left join tenants t on t.id = n.tenant_id
    where n.status <> 'removed' ${only ? sql`and n.tenant_id is not distinct from ${only.pool}` : sql``}
    order by t.name nulls first, n.name
  `;
  const now = Date.now();
  return rows.map((r) => {
    const c = r.capacity ?? {};
    // The pool's month as the minutes above count it (ADR 0535), not in Node's own time zone.
    const since = Math.max(r.monthStart.getTime(), r.createdAt.getTime());
    const possible = Math.max(1, Math.floor((now - since) / 60_000));
    return {
      id: r.id,
      name: r.name,
      pool: r.tenantId && r.poolName ? { id: r.tenantId, name: r.poolName } : null,
      status: r.status,
      up: !!r.lastSeenAt && now - r.lastSeenAt.getTime() < NODE_FRESH_SECONDS * 1000,
      lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
      version: r.version,
      languages: r.languages,
      images: r.images.length,
      cpus: c.cpus ?? null,
      load1: c.load1 ?? null,
      memUsedPct: c.memTotalMb ? pct(c.memTotalMb - (c.memFreeMb ?? 0), c.memTotalMb) : null,
      diskUsedPct: c.diskTotalMb ? pct(c.diskTotalMb - (c.diskFreeMb ?? 0), c.diskTotalMb) : null,
      sessions: c.sessions ?? 0,
      running: c.running ?? 0,
      slots: c.slots ?? null,
      uptimeSeconds: c.uptimeSeconds ?? null,
      availabilityPct: r.lastSeenAt ? Math.min(100, Math.round((1000 * r.minutesThisMonth) / possible) / 10) : null,
      tunnelIp: r.tunnelIp,
    };
  });
}

/**
 * This month in a pool, or an organisation's work: learning hours, peak sessions, refused starts,
 * the median wait. `pool` names the nodes (null: shared); `tenant` narrows to one organisation's sessions.
 */
export async function labPoolStats(
  sql: Sql,
  scope: { pool: string | null; tenant?: string },
): Promise<Omit<LabPoolStats, "pool">> {
  const ofTenant = scope.tenant ? sql`and s.tenant_id = ${scope.tenant}` : sql``;
  const period = await monthOf(sql, scope.tenant ?? scope.pool);
  const month = period.start;
  const [nodes] = await sql<
    { nodes: number; up: number; sessions: number; memUsed: number | null; memTotal: number | null }[]
  >`
    select count(*)::int as nodes,
      count(*) filter (where last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS}))::int as up,
      coalesce(sum((capacity->>'sessions')::int) filter (where last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS})), 0)::int as sessions,
      sum((capacity->>'memTotalMb')::numeric - (capacity->>'memFreeMb')::numeric) filter (where last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS})) as mem_used,
      sum((capacity->>'memTotalMb')::numeric) filter (where last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS})) as mem_total
    from lab_nodes where status = 'active' and tenant_id is not distinct from ${scope.pool}
  `;
  const [use] = await sql<{ hours: number; wait: number | null }[]>`
    select coalesce(sum(extract(epoch from (least(coalesce(s.stopped_at, now()), now()) - greatest(s.ready_at, ${month}::timestamptz)))) / 3600, 0)::float as hours,
      percentile_cont(0.5) within group (order by extract(epoch from (s.ready_at - s.started_at))) as wait
    from lab_sessions s join lab_nodes n on n.id = s.node_id
    where n.tenant_id is not distinct from ${scope.pool} and s.ready_at is not null
      and coalesce(s.stopped_at, now()) >= ${month}::timestamptz ${ofTenant}
  `;
  // The peak: the most sessions at once, from the pool's minutes (this week) and hours (the rest of the month).
  const [peak] = scope.tenant
    ? await sql<{ peak: number }[]>`
        select coalesce(max(n), 0)::int as peak from (
          select count(*) as n from lab_sessions s join lab_nodes nd on nd.id = s.node_id,
            -- zone: operation – whole hours of the sessions; the month's start is the organisation's (monthOf)
            generate_series(date_trunc('hour', greatest(s.ready_at, ${month}::timestamptz)), coalesce(s.stopped_at, now()), interval '1 hour') as h
          where nd.tenant_id is not distinct from ${scope.pool} and s.ready_at is not null and coalesce(s.stopped_at, now()) >= ${month}::timestamptz ${ofTenant}
          group by h
        ) x
      `
    : await sql<{ peak: number }[]>`
        select greatest(
          coalesce((select max(n) from (select sum(m.sessions) as n from lab_node_minutes m join lab_nodes nd on nd.id = m.node_id
            where nd.tenant_id is not distinct from ${scope.pool} and m.minute >= ${month}::timestamptz group by m.minute) a), 0),
          coalesce((select max(n) from (select sum(h.sessions_max) as n from lab_node_hours h join lab_nodes nd on nd.id = h.node_id
            where nd.tenant_id is not distinct from ${scope.pool} and h.hour >= ${month}::timestamptz group by h.hour) b), 0)
        )::int as peak
      `;
  const [refused] = await sql<{ n: number }[]>`
    select count(*)::int as n from lab_start_refusals
    where pool is not distinct from ${scope.pool} and at >= ${month}::timestamptz ${scope.tenant ? sql`and tenant_id = ${scope.tenant}` : sql``}
  `;
  return {
    month: period.key.slice(0, 7),
    nodes: nodes!.nodes,
    nodesUp: nodes!.up,
    sessionsNow: nodes!.sessions,
    learningHours: Math.round(Number(use!.hours) * 10) / 10,
    peakSessions: peak!.peak,
    refusedStarts: refused!.n,
    startWaitSeconds: use!.wait === null ? null : Math.round(Number(use!.wait)),
    memUsedPct: nodes!.memTotal ? pct(Number(nodes!.memUsed), Number(nodes!.memTotal)) : null,
  };
}
