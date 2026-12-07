/*
 * The rule for development keys, the same in the portal and in the admin console (docs/development-keys.md).
 * This file is kept word for word alike in both repositories, and both test it against the same cases
 * (test/dev-key-cases.json).
 *
 * The known development keys and other development settings (the portal's session key and
 * key-encryption key, its developer sign-in and private outbound addresses; the console's data key)
 * hold only for a process on one machine:
 *   - NODE_ENV=production: never.
 *   - NODE_ENV=development, or no NODE_ENV: every database, every Redis and every address of its own
 *     (where browsers reach it) is on this machine.
 *   - NODE_ENV=test: every database is on this machine (the tests' other addresses are made up).
 * Anything else is a server. A server must say NODE_ENV=production, which asks for its own keys: one
 * that doesn't is refused at start.
 *
 * On this machine: localhost, 127.0.0.0/8 and ::1 as addresses, and a Unix socket (an empty host).
 * A name is a name, also when it starts like an address (127.db.example is any host). An own address
 * may also be a subdomain of localhost (app.localhost: browsers keep it on the machine);
 * a database or a Redis may not, as their clients ask the DNS for it.
 */
import { isIP } from "node:net";
/** Runtime environment used when deciding whether development credentials may be used. */
export type DevMode = "development" | "test" | "production";

/** Collects the service and storage addresses checked before development keys are allowed. */
export interface DevPlaces {
  /** NODE_ENV as set; unset counts as development. */
  mode: string | undefined;
  /** Every database URL the process uses (PostgreSQL, also with several hosts). */
  databases: string[];
  /** Every Redis URL it uses (none for the console). */
  redis: string[];
  /** Its own addresses, where browsers reach it. */
  origins: string[];
}

const loopback = (host: string) => {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "::1" || (isIP(h) === 4 && h.startsWith("127."));
};

/** Whether a URL of one of the given protocols points at this machine; a socket counts where `socket` says so. */
export function onThisMachine(
  raw: string,
  protocols: string[],
  opts: { socket?: boolean; subdomains?: boolean } = {},
): boolean {
  // A PostgreSQL URL may name several hosts ("postgres://u@127.0.0.1:5442,127.0.0.1:5443/db", the
  // failover drill), which URL can't parse: each of them must be on this machine.
  const several = /^([a-z]+:\/\/(?:[^@/?#]*@)?)([^/?#]*,[^/?#]*)(.*)$/i.exec(raw);
  if (several) {
    const hosts = several[2]!.split(",");
    return hosts.every(
      (h) => h !== "" && onThisMachine(`${several[1]}${h}${several[3]}`, protocols, { subdomains: opts.subdomains }),
    );
  }
  try {
    const url = new URL(raw);
    if (!protocols.includes(url.protocol)) return false;
    if (url.hostname === "") return !!opts.socket;
    const h = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return loopback(h) || (!!opts.subdomains && h.endsWith(".localhost"));
  } catch {
    return false;
  }
}

/** Whether the development keys may hold for this process (see above). */
export function developmentKeysAllowed(p: DevPlaces): boolean {
  const mode = p.mode || "development";
  if (mode === "production") return false;
  const databases = p.databases.every((u) => onThisMachine(u, ["postgres:", "postgresql:"], { socket: true }));
  if (mode === "test") return databases;
  return (
    mode === "development" &&
    databases &&
    p.redis.every((u) => onThisMachine(u, ["redis:", "rediss:"])) &&
    p.origins.every((u) => onThisMachine(u, ["http:", "https:"], { subdomains: true }))
  );
}

/** What a server without NODE_ENV=production hears at start. */
export const notOneMachine = (mode: string | undefined) =>
  `NODE_ENV=${mode || "(unset)"} is for one machine only (its databases, Redis and own addresses on localhost; tests: a local database): a server needs NODE_ENV=production, which asks for its own keys and turns off the development settings`;
