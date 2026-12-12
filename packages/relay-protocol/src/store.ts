// The relay node's side of the database: its beat (key included), taking a session once, and its end.
import type { Sql } from "postgres";
import type { RelayMode, RelayProvider } from "./providers.js";
import { registeredKey } from "./crypto.js";

/** A session a node took: who, what for, the sealed credential, and how long it may run. */
export interface RelayClaim {
  id: string;
  tenantId: string | null;
  userId: string;
  /** Whom the node's own limit counts: the platform account where there is one, else the learner record (ADR 0356). */
  personId: string;
  provider: RelayProvider;
  mode: RelayMode;
  maxSeconds: number;
  /** Sealed to the node (crypto.ts); cleared in the row by the claim itself. */
  sealed: string;
}

export interface RelayEnd {
  seconds: number;
  framesIn: number;
  framesOut: number;
  reason: string;
}

export interface RelayNodeBeat {
  name: string;
  region: string;
  publicUrl: string;
  capacity: number;
  publicKey: string;
  version: string | null;
  active: number;
}

/** Where a node keeps its sessions: the database (pgRelayStore), or memory in tests. */
export interface RelayStore {
  /** Registers the node or beats (publicKey: the full key, publicKeyOf); returns its id. */
  beat(node: RelayNodeBeat): Promise<string>;
  /**
   * Takes a session once: only on this node, only before `connect_by`, only with the ticket's hash,
   * only if no one took it before. The ticket and the credential are cleared in the same statement.
   */
  claim(nodeId: string, sessionId: string, hash: string): Promise<RelayClaim | null>;
  /** Records the end: counts and durations only. */
  end(nodeId: string, sessionId: string, end: RelayEnd): Promise<void>;
  /**
   * Of these sessions running on the node, the ones the API asked to stop (`stop_requested_at`, ADR 0358):
   * a new start of the live tutor or presenter, or its end route. The node closes them as at a normal end.
   */
  stops(nodeId: string, sessionIds: string[]): Promise<string[]>;
}

const REASON = /^[a-z_]{1,40}$/;

/**
 * The node's side of `relay_nodes` and `relay_sessions` (ADR 0334), with the node's own database role.
 * A beat registers the compact key; the ML-KEM key goes once into `relay_node_kem_keys` (ADR 0610).
 */
export function pgRelayStore(sql: Sql): RelayStore {
  const kemStored = new Set<string>();
  return {
    async beat(n) {
      const { compact, kem } = registeredKey(n.publicKey);
      if (kem && !kemStored.has(kem.hash)) {
        await sql`insert into relay_node_kem_keys (hash, public_key) values (${kem.hash}, ${kem.key}) on conflict (hash) do nothing`;
        kemStored.add(kem.hash);
      }
      const [row] = await sql<{ id: string }[]>`
        insert into relay_nodes (name, region, public_url, capacity, public_key, version, active_sessions, last_seen_at)
        values (${n.name}, ${n.region}, ${n.publicUrl}, ${n.capacity}, ${compact}, ${n.version}, ${n.active}, now())
        on conflict (name) do update set region = excluded.region, public_url = excluded.public_url, capacity = excluded.capacity,
          public_key = excluded.public_key, version = excluded.version, active_sessions = excluded.active_sessions, last_seen_at = now()
        returning id
      `;
      return row!.id;
    },
    async claim(nodeId, sessionId, hash) {
      const [row] = await sql<
        {
          id: string;
          tenantId: string | null;
          userId: string;
          personId: string;
          provider: RelayProvider;
          mode: RelayMode;
          maxSeconds: number;
          sealed: string | null;
        }[]
      >`
        update relay_sessions r set ticket_hash = null, credential = null, connected_at = now()
        from (
          select id, credential from relay_sessions
          where id = ${sessionId} and node_id = ${nodeId} and ticket_hash = ${hash}
            and connected_at is null and ended_at is null and connect_by > now()
          for update
        ) old
        where r.id = old.id
        returning r.id, r.tenant_id, r.user_id, coalesce(r.person_id, r.user_id) as person_id, r.provider, r.mode, r.max_seconds, old.credential as sealed
      `;
      return row?.sealed ? { ...row, sealed: row.sealed } : null;
    },
    async end(nodeId, sessionId, e) {
      await sql`
        update relay_sessions set ended_at = now(), seconds = ${Math.max(0, Math.round(e.seconds))},
          frames_in = ${Math.max(0, e.framesIn)}, frames_out = ${Math.max(0, e.framesOut)},
          end_reason = ${REASON.test(e.reason) ? e.reason : "unknown"}
        where id = ${sessionId} and node_id = ${nodeId} and ended_at is null
      `;
    },
    async stops(nodeId, sessionIds) {
      if (!sessionIds.length) return [];
      const rows = await sql<{ id: string }[]>`
        select id from relay_sessions
        where node_id = ${nodeId} and id in ${sql(sessionIds)} and stop_requested_at is not null and ended_at is null
      `;
      return rows.map((r) => r.id);
    },
  };
}
