// The update's check of the API's database and Redis settings against the TLS policy (ADR 0615).
/**
 * `node dist/db/connection-tls-cli.js <settings file>`: deploy/app-update.sh runs it after the build, before
 * anything changes, on the API's settings and, where this server runs a relay node, on /etc/academy/relay.env. PostgreSQL and Redis past this machine only with a checked certificate (db/tls-policy.ts):
 * the new API refuses to start otherwise. A database URL with a weaker sslmode beside a CA of the server's own
 * (DATABASE_SSL_CA_FILE: the API checked the certificate and the host against it already, pg_dump only the
 * certificate) is set to sslmode=verify-full in the file; any other is named, and the exit code is 1.
 */
import "../commons/pq-tls-boot.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { databaseTlsProblem, redisTlsProblem } from "./tls-policy.js";

/** What fixConnectionTls made of a settings file: its new text, what it changed, or why it can't go on. */
export interface ConnectionTlsResult {
  text: string;
  changed: string[];
  problem?: string;
}

/** The value of a setting in an env file's text (the last one, quotes taken off), or "". */
function setting(text: string, key: string): string {
  const all = [...text.matchAll(new RegExp(`^${key}=(.*)$`, "gm"))];
  return (all.at(-1)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
}

/** The URL with sslmode=verify-full in place of every sslmode it had, or added. */
export function withVerifyFull(url: string): string {
  if (/[?&]sslmode=/.test(url))
    return url.replace(/([?&])sslmode=[^&#]*/g, (_m, sep: string) => `${sep}sslmode=verify-full`);
  return `${url}${url.includes("?") ? "&" : "?"}sslmode=verify-full`;
}

/** The database URLs a settings file may hold, each with the setting that names its server's CA. */
const DATABASE_SETTINGS = [
  ["DATABASE_URL", "DATABASE_SSL_CA_FILE"],
  ["CONTROL_DATABASE_URL", "DATABASE_SSL_CA_FILE"],
  ["RELAY_DATABASE_URL", "RELAY_DATABASE_SSL_CA_FILE"],
] as const;

/** Brings a settings file's database URLs to verify-full where its CA allows; names what it can't fix. */
export function fixConnectionTls(
  text: string,
  fileExists: (path: string) => boolean = existsSync,
): ConnectionTlsResult {
  const changed: string[] = [];
  // The API's settings and the relay's (/etc/academy/relay.env): each URL with the CA file of its own file.
  for (const [key, caKey] of DATABASE_SETTINGS) {
    const url = setting(text, key);
    const problem = url ? databaseTlsProblem(key, url) : undefined;
    if (!problem) continue;
    const ca = setting(text, caKey);
    const fixed = withVerifyFull(url);
    if (!ca || !fileExists(ca) || databaseTlsProblem(key, fixed)) return { text, changed, problem };
    text = text.replace(new RegExp(`^${key}=.*$`, "gm"), () => `${key}=${fixed}`);
    changed.push(`${key}: sslmode=verify-full now (the database server's CA ${ca} checks its certificate)`);
  }
  const redis = setting(text, "REDIS_URL");
  const problem = redis ? redisTlsProblem("REDIS_URL", redis) : undefined;
  return problem ? { text, changed, problem } : { text, changed };
}

/** The command: fixes the file in place, or says why not. */
function main(file: string | undefined): number {
  if (!file) {
    console.error("usage: connection-tls-cli.js <the API's or the relay's settings file>");
    return 2;
  }
  const before = readFileSync(file, "utf8");
  const result = fixConnectionTls(before);
  if (result.problem) {
    console.error(`!! ${result.problem}`);
    return 1;
  }
  if (result.text !== before) writeFileSync(file, result.text);
  for (const line of result.changed) console.log(line);
  return 0;
}

if (process.argv[1]?.endsWith("connection-tls-cli.js")) process.exitCode = main(process.argv[2]);
