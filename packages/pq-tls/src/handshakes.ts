// Every outgoing handshake's key exchange, counted in memory by host and group and written out every five minutes
// (portal ADR 0628). DB-free: the process that writes gives the function that runs a statement.

/** The handshakes with one host in one group since the last flush. */
export interface HandshakeRecord {
  host: string;
  group: string;
  count: number;
  firstSeen: Date;
  lastSeen: Date;
}

/** At most this many (host, group) pairs are kept between flushes; past that the one seen longest ago goes. */
export const MAX_HANDSHAKE_KEYS = 500;
/** How often each process writes its handshakes out. */
export const HANDSHAKE_FLUSH_MS = 5 * 60_000;

// In insertion order, refreshed on each handshake: the first key is the one seen longest ago.
const seen = new Map<string, HandshakeRecord>();

/** Counts a finished handshake with `host` that used `group` (hybrid or classic). */
export function recordHandshake(host: string, group: string, at: Date = new Date()): void {
  const name = host.slice(0, 255);
  const key = `${name}\n${group}`;
  const known = seen.get(key);
  if (known) {
    seen.delete(key);
    known.count += 1;
    known.lastSeen = at;
    seen.set(key, known);
    return;
  }
  seen.set(key, { host: name, group, count: 1, firstSeen: at, lastSeen: at });
  const oldest = seen.size > MAX_HANDSHAKE_KEYS ? seen.keys().next().value : undefined;
  if (oldest !== undefined) seen.delete(oldest);
}

/** The handshakes counted since the last call; the count starts again from nothing. */
export function takeHandshakes(): HandshakeRecord[] {
  const records = [...seen.values()];
  seen.clear();
  return records;
}

/** A record as it arrives over the wire (ISO times) or from takeHandshakes (dates). */
export type HandshakeInput = Omit<HandshakeRecord, "firstSeen" | "lastSeen"> & {
  firstSeen: Date | string;
  lastSeen: Date | string;
};

/** Runs one statement with positional parameters (postgres.js: `(text, params) => sql.unsafe(text, params)`). */
export type RunStatement = (text: string, params: unknown[]) => Promise<unknown>;

// One row per (component, host, group): counts add up, the first and last sightings widen. Pairs named twice in one
// batch (possible from a lab node) are summed first, as one row may be changed only once per statement. The JSON goes
// as text: a parameter typed jsonb would be encoded as a JSON string a second time.
const UPSERT = `insert into tls_handshakes as t (component, host, tls_group, first_seen, last_seen, handshakes)
select $1, r.host, r."group", min(r."firstSeen"), max(r."lastSeen"), sum(r.count)::bigint
from jsonb_to_recordset($2::text::jsonb) as r(host text, "group" text, count bigint, "firstSeen" timestamptz, "lastSeen" timestamptz)
group by r.host, r."group"
on conflict (component, host, tls_group) do update set
  handshakes = t.handshakes + excluded.handshakes,
  first_seen = least(t.first_seen, excluded.first_seen),
  last_seen = greatest(t.last_seen, excluded.last_seen)`;
// A peer not seen for 30 days goes: the table stays small.
const PRUNE = `delete from tls_handshakes where last_seen < now() - interval '30 days'`;

/** Adds `records` to tls_handshakes under `component` ('api', 'relay', 'connector-host', 'lab-node:<id>'). */
export async function storeHandshakes(run: RunStatement, component: string, records: HandshakeInput[]): Promise<void> {
  if (!records.length) return;
  const rows = records.map((r) => ({
    host: r.host,
    group: r.group,
    count: r.count,
    firstSeen: r.firstSeen,
    lastSeen: r.lastSeen,
  }));
  await run(UPSERT, [component, JSON.stringify(rows)]);
}

/** Deletes the rows not seen for 30 days. */
export async function pruneHandshakes(run: RunStatement): Promise<void> {
  await run(PRUNE, []);
}

/**
 * Hands the handshakes counted to `write` every `everyMs` (an unref'd timer: it never keeps the process up). A failed
 * write loses that batch and is reported once, until a write succeeds again: the overview is a count, not a ledger.
 */
export function flushHandshakesEvery(
  write: (records: HandshakeRecord[]) => Promise<void>,
  onError: (err: unknown) => void,
  everyMs: number = HANDSHAKE_FLUSH_MS,
): NodeJS.Timeout {
  let failing = false;
  const timer = setInterval(() => {
    const records = takeHandshakes();
    void Promise.resolve()
      .then(() => write(records))
      .then(
        () => {
          failing = false;
        },
        (err: unknown) => {
          if (!failing) onError(err);
          failing = true;
        },
      );
  }, everyMs);
  timer.unref();
  return timer;
}
