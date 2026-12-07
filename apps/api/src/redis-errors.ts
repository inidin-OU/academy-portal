import type { Redis } from "ioredis";

type Log = { warn(obj: unknown, msg?: string): void };

/** One line per connection and minute at most: ioredis reports every reconnect attempt. */
const QUIET_MS = 60_000;

/**
 * A listener for a Redis connection's errors, and for every connection duplicated from it (ADR 0526).
 * Without one, ioredis writes "Unhandled error event" past the log for each reconnect attempt while
 * Redis is away; with one, the log has a warning a minute per connection, which says which one. The
 * connection reconnects on its own either way; commands still fail as before.
 */
export function watchRedis<T extends Redis>(conn: T, log: Log, name = "redis"): T {
  let last = 0;
  conn.on("error", (err: unknown) => {
    if (Date.now() - last < QUIET_MS) return;
    last = Date.now();
    log.warn({ err, connection: name }, "Redis connection failed; it reconnects by itself");
  });
  const duplicate = conn.duplicate.bind(conn);
  conn.duplicate = ((...args: Parameters<Redis["duplicate"]>) =>
    watchRedis(duplicate(...args), log, `${name} (copy)`)) as T["duplicate"];
  return conn;
}
