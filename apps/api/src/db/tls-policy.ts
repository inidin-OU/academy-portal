// How a connection to the database server or Redis must be secured: verify-full and rediss:// past this machine.
import { databaseTlsProblem, redisTlsProblem } from "@academy/pq-tls";

/**
 * The TLS a database or Redis connection must use (ADR 0615).
 *
 * The database server is a machine of its own; what crosses the network to it must be TLS whose certificate is
 * checked against the host connected to: `sslmode=verify-full` for PostgreSQL (`require` checks no certificate, so
 * whoever sits on the path reads along), `rediss://` for Redis. Only a connection that stays on this machine may
 * go without: the loopback or a Unix socket, or a container's service name on the same
 * Docker host (the Docker variant's `postgres` and `redis`: one label, no dot).
 *
 * A CA file of the database server's own (DATABASE_SSL_CA_FILE, ADR 0428) makes the client check the certificate
 * and the host whatever the URL says (db/tls.ts); the URL still has to say verify-full, because the shell tools
 * (pg_dump before a migration, psql) read the sslmode from it.
 *
 * The rule itself lives in `@academy/pq-tls` (connection-policy.ts), so the relay refuses the same URLs at its start.
 */

export { databaseTlsProblem, redisTlsProblem };

/** The connection settings config.ts checks at start. */
interface ConnectionEnv {
  DATABASE_URL: string;
  CONTROL_DATABASE_URL?: string;
  REDIS_URL: string;
}

/** Stops the start on the first database or Redis URL that would cross the network unchecked. */
export function checkConnectionTls(parsed: ConnectionEnv): void {
  const control = parsed.CONTROL_DATABASE_URL;
  const problem =
    databaseTlsProblem("DATABASE_URL", parsed.DATABASE_URL) ??
    (control ? databaseTlsProblem("CONTROL_DATABASE_URL", control) : undefined) ??
    redisTlsProblem("REDIS_URL", parsed.REDIS_URL);
  if (problem) throw new Error(problem);
}
