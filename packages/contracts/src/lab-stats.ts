/** Statistics and monitoring of the lab nodes (ADR 0189). */

export const labNodeStatuses = ["active", "draining", "removed"] as const;
export type LabNodeStatus = (typeof labNodeStatuses)[number];

export interface LabNodeView {
  id: string;
  name: string;
  /** The organisation whose own pool it is; null: the shared pool. */
  pool: { id: string; name: string } | null;
  status: LabNodeStatus;
  /** Reported within the last minute. */
  up: boolean;
  lastSeenAt: string | null;
  version: string | null;
  languages: string[];
  images: number;
  /** The last heartbeat's values. */
  cpus: number | null;
  load1: number | null;
  memUsedPct: number | null;
  diskUsedPct: number | null;
  sessions: number;
  running: number;
  slots: number | null;
  uptimeSeconds: number | null;
  /** Share of this month's minutes it reported, since it was registered. */
  availabilityPct: number | null;
  /** A remote node's address in the tunnel (ADR 0213); null for the main server's own. */
  tunnelIp: string | null;
}

export interface LabPoolStats {
  /** null: the shared pool, or an organisation's work in it. */
  pool: { id: string; name: string } | null;
  month: string;
  nodes: number;
  nodesUp: number;
  sessionsNow: number;
  learningHours: number;
  peakSessions: number;
  refusedStarts: number;
  /** Median wait from pressing start to a ready session, in seconds. */
  startWaitSeconds: number | null;
  memUsedPct: number | null;
}

export const labNodeName = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** An organisation's administrators: their lab use this month and, with an own pool, its nodes. */
export interface OrgLabUsage {
  /** Whether the organisation has its own pool; else it uses places in the shared one. */
  ownPool: boolean;
  usage: LabPoolStats;
  nodes: LabNodeView[];
}
