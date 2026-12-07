import { createHash } from "node:crypto";
import type postgres from "postgres";
import type { Tx } from "../db/client.js";
import { withThrough } from "./through.js";

/** Hash of the empty chain: the first entry of every tenant links to this. */
export const GENESIS = "0".repeat(64);

export interface AuditEntry {
  seq: number;
  actorId: string | null;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
  createdAt: string;
  prevHash: string;
  hash: string;
}

/** Canonical JSON (sorted keys) so the hash does not depend on key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function entryHash(tenantId: string, e: Omit<AuditEntry, "hash">): string {
  const body = canonical({
    tenantId,
    seq: e.seq,
    actorId: e.actorId,
    action: e.action,
    target: e.target,
    details: e.details,
    createdAt: e.createdAt,
    prevHash: e.prevHash,
  });
  return createHash("sha256").update(body).digest("hex");
}

/**
 * Appends a security-relevant action to the tenant's audit log (HLD §18,
 * SOC 2 CC7 / ISO 27001 A.8.15). Runs inside the caller's transaction, so the
 * entry exists exactly when the action committed. Keep `details` free of
 * personal data: ids, roles and counts, not names or emails.
 */
export async function audit(
  tx: Tx,
  input: {
    tenantId: string;
    actorId: string | null;
    action: string;
    target?: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  // One writer per tenant chain at a time.
  await tx`select pg_advisory_xact_lock(hashtext('audit:' || ${input.tenantId}))`;
  const [last] = await tx<{ seq: string; hash: string }[]>`
    select seq, hash from audit_log where tenant_id = ${input.tenantId} order by seq desc limit 1
  `;
  const entry = {
    seq: last ? Number(last.seq) + 1 : 1,
    actorId: input.actorId,
    action: input.action,
    target: input.target ?? null,
    // The device or app the person acted through, when they did (ADR 0435).
    details: withThrough(input.details),
    // Millisecond precision, as stored and as hashed.
    createdAt: new Date().toISOString(),
    prevHash: last?.hash ?? GENESIS,
  };
  const hash = entryHash(input.tenantId, entry);
  await tx`
    insert into audit_log (tenant_id, seq, actor_id, action, target, details, created_at, prev_hash, hash)
    values (${input.tenantId}, ${entry.seq}, ${entry.actorId}, ${entry.action}, ${entry.target},
            ${tx.json(entry.details as postgres.JSONValue)}, ${entry.createdAt}, ${entry.prevHash}, ${hash})
  `;
}

interface Row {
  seq: string;
  actorId: string | null;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
  createdAt: Date;
  prevHash: string;
  hash: string;
}

export const toEntry = (r: Row): AuditEntry => ({
  seq: Number(r.seq),
  actorId: r.actorId,
  action: r.action,
  target: r.target,
  details: r.details,
  createdAt: r.createdAt.toISOString(),
  prevHash: r.prevHash,
  hash: r.hash,
});

/** Re-computes the whole chain; reports the first entry that does not match. */
export async function verifyChain(
  tx: Tx,
  tenantId: string,
): Promise<{ valid: boolean; entries: number; brokenAt: number | null; head: string }> {
  const rows = await tx<Row[]>`
    select seq, actor_id, action, target, details, created_at, prev_hash, hash from audit_log where tenant_id = ${tenantId} order by seq
  `;
  let prev = GENESIS;
  let expectedSeq = 1;
  for (const r of rows) {
    const e = toEntry(r);
    if (e.seq !== expectedSeq || e.prevHash !== prev || entryHash(tenantId, e) !== e.hash) {
      return { valid: false, entries: rows.length, brokenAt: e.seq, head: prev };
    }
    prev = e.hash;
    expectedSeq++;
  }
  return { valid: true, entries: rows.length, brokenAt: null, head: prev };
}

/**
 * Who makes a change: a person, or an organisation's machine client (no person; the client is
 * named in the details). Shared services take this so the portal and the integration API audit alike.
 */
export interface Acting {
  tenantId: string;
  userId: string | null;
  details?: Record<string, unknown>;
}

export const auditBy = (by: Acting, action: string, target: string, details?: Record<string, unknown>) => ({
  tenantId: by.tenantId,
  actorId: by.userId,
  action,
  target,
  ...(details || by.details ? { details: { ...details, ...by.details } } : {}),
});
