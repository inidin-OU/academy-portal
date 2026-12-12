// How a connection to the database server or Redis must be secured (the portal's ADR 0615): verify-full and
// rediss:// past this machine. Shared by the API (db/tls-policy.ts) and the relay (apps/relay/src/main.ts), so both
// refuse the same URLs at start.
import { isIP } from "node:net";

/**
 * The database server is a machine of its own; what crosses the network to it must be TLS whose certificate is
 * checked against the host connected to: `sslmode=verify-full` for PostgreSQL (`require` checks no certificate, so
 * whoever sits on the path reads along), `rediss://` for Redis. Only a connection that stays on this machine may go
 * without: the loopback or a Unix socket, or a container's service name on the same Docker host (the Docker variant's
 * `postgres` and `redis`: one label, no dot).
 */

const POSTGRES = ["postgres:", "postgresql:"];
const REDIS = ["redis:", "rediss:"];

/** Every host a URL names (a PostgreSQL URL may name several: "postgres://u@h1:5432,h2:5433/db"); "" for a socket. */
function hosts(url: string): string[] {
  const m = /^[a-z]+:\/\/(?:[^@/?#]*@)?([^/?#]*)/i.exec(url);
  if (!m) return [];
  return m[1]!.split(",").map((h) => h.replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1"));
}

/** The loopback: localhost, ::1 or 127.0.0.0/8. */
function loopback(host: string): boolean {
  const h = host.toLowerCase();
  return h === "localhost" || h === "::1" || (isIP(h) === 4 && h.startsWith("127."));
}

/** A container's service name on the same Docker host: one label, no dot, no IPv6 colon. */
const serviceName = (host: string) => /^[a-z][a-z0-9_-]*$/i.test(host) && host.toLowerCase() !== "localhost";

/** True when every host of the URL is this machine: a socket (no host), the loopback, or a Docker service. */
function local(url: string): boolean {
  const all = hosts(url);
  return all.length > 0 && all.every((h) => h === "" || serviceName(h) || loopback(h));
}

/** The URL's sslmode (the last one, as libpq reads it), or undefined. */
function sslmode(url: string): string | undefined {
  const query = url.split("?")[1];
  return query ? (new URLSearchParams(query).getAll("sslmode").pop() ?? undefined) : undefined;
}

/**
 * Why a PostgreSQL URL may not be used, or undefined when it may: past this machine only with sslmode=verify-full.
 * `name` is the setting's name for the message (DATABASE_URL, CONTROL_DATABASE_URL, RELAY_DATABASE_URL).
 */
export function databaseTlsProblem(name: string, url: string): string | undefined {
  if (!POSTGRES.some((p) => url.toLowerCase().startsWith(`${p}//`))) return `${name} is no postgres:// URL`;
  if (local(url)) return undefined;
  const mode = sslmode(url);
  if (mode === "verify-full") return undefined;
  return (
    `${name}: the database server ${hosts(url).join(",")} is another machine, so the URL needs ?sslmode=verify-full ` +
    `(it says ${mode ? `sslmode=${mode}` : "no sslmode"}): TLS whose certificate is checked, with ` +
    `a CA file of its own where the server has one`
  );
}

/** Why a Redis URL may not be used, or undefined when it may: past this machine only rediss:// (TLS). */
export function redisTlsProblem(name: string, url: string): string | undefined {
  const lower = url.toLowerCase();
  if (lower.startsWith("rediss://")) return undefined;
  if (!REDIS.some((p) => lower.startsWith(`${p}//`))) return `${name} is no redis:// or rediss:// URL`;
  if (local(url)) return undefined;
  return (
    `${name}: Redis at ${hosts(url).join(",")} is another machine, so the URL needs rediss:// (TLS), ` +
    `with REDIS_TLS_CA_FILE for a CA of its own`
  );
}
