/**
 * The key exchange of every outgoing handshake (ADR 0628): the API's own every five minutes, the connector host's
 * and the lab nodes' as they send them, all into tls_handshakes for the console's post-quantum overview.
 */
import { flushHandshakesEvery, pruneHandshakes, storeHandshakes, type HandshakeInput } from "@academy/pq-tls";
import { z } from "zod";
import type { Sql } from "../db/client.js";

/** A key-exchange group's name: letters, digits, '_' and '-'. */
const GROUP = /^[A-Za-z0-9_-]{1,40}$/;

/** Handshake counts as the connector host sends them (at most `max`). */
export const handshakeRecords = (max: number) =>
  z
    .array(
      z.object({
        host: z.string().min(1).max(255),
        group: z.string().regex(GROUP),
        count: z.number().int().min(1).max(1_000_000_000),
        firstSeen: z.iso.datetime({ offset: true }),
        lastSeen: z.iso.datetime({ offset: true }),
      }),
    )
    .max(max);

/** Adds handshake counts under `component` ('api', 'relay', 'connector-host', 'lab-node:<node id>'). */
export function addHandshakes(sql: Sql, component: string, records: HandshakeInput[]): Promise<void> {
  // A platform table, no organisation's data: no withTenant.
  return storeHandshakes((text, params) => sql.unsafe(text, params as never[]), component, records);
}

/**
 * A lab node's handshakes from its heartbeat, as `lab-node:<node id>`. The heartbeat's schema (node-protocol.ts, kept
 * equal with the lab node's copy) checks lengths; a group of other characters is left out here. A failure is logged
 * and never fails the heartbeat.
 */
export async function storeNodeHandshakes(
  sql: Sql,
  node: { id: string; name: string },
  tls: HandshakeInput[] | undefined,
  log: { warn: (o: object, msg: string) => void },
): Promise<void> {
  const records = (tls ?? []).filter((r) => r.host.length > 0 && GROUP.test(r.group));
  if (!records.length) return;
  await addHandshakes(sql, `lab-node:${node.id}`, records).catch((err: unknown) =>
    log.warn({ err, node: node.name }, "lab node: its TLS handshakes could not be written"),
  );
}

/** Writes the API's own handshakes every five minutes and deletes rows unseen for 30 days; a failure is logged once. */
export function startHandshakeFlush(sql: Sql, log: { warn: (o: object, msg: string) => void }): NodeJS.Timeout {
  return flushHandshakesEvery(
    async (records) => {
      await addHandshakes(sql, "api", records);
      await pruneHandshakes((text, params) => sql.unsafe(text, params as never[]));
    },
    (err) => log.warn({ err }, "TLS handshakes could not be written (the post-quantum overview misses them)"),
  );
}
