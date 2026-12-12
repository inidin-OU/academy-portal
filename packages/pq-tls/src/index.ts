// Post-quantum TLS options and process defaults for every outgoing connection of the platform (ADR 0610).
import { subscribe } from "node:diagnostics_channel";
import tls, { type TLSSocket } from "node:tls";
import { recordHandshake } from "./handshakes.js";

// The rule for database and Redis URLs past this machine (ADR 0615): shared by the API and the relay.
export { databaseTlsProblem, redisTlsProblem } from "./connection-policy.js";
// Every handshake's group, counted for the console's post-quantum overview (ADR 0628).
export {
  flushHandshakesEvery,
  HANDSHAKE_FLUSH_MS,
  MAX_HANDSHAKE_KEYS,
  pruneHandshakes,
  recordHandshake,
  storeHandshakes,
  takeHandshakes,
  type HandshakeInput,
  type HandshakeRecord,
  type RunStatement,
} from "./handshakes.js";

/**
 * Post-quantum TLS for every connection the platform opens (portal ADR 0610).
 *
 * TLS 1.3 only, and the key exchange is the hybrid X25519MLKEM768 (X25519 + ML-KEM-768): traffic
 * recorded today can't be opened later with a quantum computer. Our own peers (Redis, lab nodes,
 * the relay's and the API's peers in our network) speak only the hybrid; third parties (mail
 * providers, OVHcloud's KMS, sign-in providers, directories, AI providers) may fall back to plain
 * X25519, and each fallback is logged with the host, so it can be asked of them.
 *
 * Every TLS option the code creates goes through this module; `scripts/tls-check.mjs` (part of
 * `pnpm lint`) fails on one that doesn't.
 */

/** The hybrid group: X25519 and ML-KEM-768 together. */
export const HYBRID_GROUP = "X25519MLKEM768";
/** Our own peers: the hybrid and nothing else. */
export const OWN_GROUPS = HYBRID_GROUP;
/** Third parties: the hybrid first, then X25519, P-256 and P-384 as the logged fallback (Microsoft (sign-in, Graph, SharePoint, Azure AI), OVHcloud's KMS and others offer only the NIST curves). */
export const THIRD_PARTY_GROUPS = `${HYBRID_GROUP}:X25519:P-256:P-384`;
/**
 * The database server runs PostgreSQL 18 (ADR 0615): `ssl_groups = 'X25519MLKEM768'` on the platform's
 * own server makes every handshake the hybrid; the server decides, and the CI checks it
 * (apps/api/scripts/pg-tls-handshake.ts). The client still offers X25519 after it for a self-hosted
 * database server whose OpenSSL has no ML-KEM yet (before 3.5: Debian 12, EL 9); the classic P-256 that
 * PostgreSQL 17 used is no longer offered.
 */
export const POSTGRES_GROUPS = `${HYBRID_GROUP}:X25519`;
/**
 * The process's defaults, for connections libraries open on their own (fetch, the AI SDKs,
 * WebSockets, a database URL's sslmode): the hybrid first, X25519 logged, as for third parties.
 */
export const DEFAULT_GROUPS = THIRD_PARTY_GROUPS;
/** The lowest TLS version anywhere: the hybrid groups exist only in TLS 1.3. */
export const MIN_VERSION = "TLSv1.3" as const;

/** The two settings every outgoing TLS option carries. */
export interface PqTls {
  minVersion: typeof MIN_VERSION;
  ecdhCurve: string;
}

/** TLS options to one of our own peers (Redis, a lab node, the managed review model): hybrid only. */
export function ownPeerTls<T extends object>(options: T = {} as T): T & PqTls {
  return { ...options, minVersion: MIN_VERSION, ecdhCurve: OWN_GROUPS };
}

/** TLS options to a third party (mail, KMS, sign-in, directory, any public address): hybrid first, X25519 logged. */
export function thirdPartyTls<T extends object>(options: T = {} as T): T & PqTls {
  return { ...options, minVersion: MIN_VERSION, ecdhCurve: THIRD_PARTY_GROUPS };
}

/** TLS options to the PostgreSQL server: the hybrid first, X25519 only for a server without ML-KEM (POSTGRES_GROUPS). */
export function postgresTls<T extends object>(options: T = {} as T): T & PqTls {
  return { ...options, minVersion: MIN_VERSION, ecdhCurve: POSTGRES_GROUPS };
}

// OpenSSL's names of the NIST curves, as Node reports them, in the form the console and tls_handshakes use (ADR 0628).
const CURVE_NAMES: Record<string, string> = { prime256v1: "P-256", secp384r1: "P-384", secp521r1: "P-521" };

/** A group's name as stored and shown: the NIST curves as P-256, P-384 and P-521, everything else as it is. */
export function groupName(name: string): string {
  return CURVE_NAMES[name] ?? name;
}

/** The key-exchange group a finished handshake used ("X25519MLKEM768", "X25519", "P-256", …), or undefined. */
export function negotiatedGroup(socket: TLSSocket): string | undefined {
  // Node 26 reports a hybrid as { type: "TLSGroup", name }, a classic curve as { type: "ECDH", name }.
  const info = socket.getEphemeralKeyInfo() as { name?: string } | null;
  return info?.name ? groupName(info.name) : undefined;
}

/** Where a fallback is reported: the host and the group used instead of the hybrid. */
export type FallbackWarning = (host: string, group: string) => void;

let warning: FallbackWarning = (host, group) =>
  console.warn(`TLS to ${host} used ${group}, not the post-quantum ${HYBRID_GROUP}`);
// Once per host and hour: a mail provider without the hybrid would otherwise fill the log.
const lastWarned = new Map<string, number>();
const WARN_EVERY_MS = 3_600_000;

/**
 * Counts every finished handshake by host and group (ADR 0628), and logs (once an hour per host) when it didn't use
 * the hybrid group.
 */
export function checkGroup(socket: TLSSocket, host: string): void {
  const group = negotiatedGroup(socket);
  if (!group) return;
  recordHandshake(host, group);
  if (group === HYBRID_GROUP) return;
  const now = Date.now();
  if ((lastWarned.get(host) ?? 0) > now - WARN_EVERY_MS) return;
  lastWarned.set(host, now);
  if (lastWarned.size > 1000) lastWarned.clear();
  warning(host, group);
}

/** Checks the group once the socket's handshake is done (for a socket upgraded with tls.connect({ socket })). */
export function watchGroup(socket: TLSSocket, host: string): TLSSocket {
  // Before the caller's own listener: one that ends the socket at once would leave no group to read.
  socket.prependOnceListener("secureConnect", () => checkGroup(socket, host));
  return socket;
}

let applied = false;

/**
 * Sets the process's TLS defaults (TLS 1.3, DEFAULT_GROUPS) and watches every new outgoing TLS
 * connection, including those libraries open on their own, for a handshake without the hybrid.
 * Called first thing by every entry point (the API, its command-line tools, the relay, the
 * connector host and runtimes); calling it again only replaces where warnings go.
 */
export function applyPqTlsDefaults(warn?: FallbackWarning): void {
  if (warn) warning = warn;
  if (applied) return;
  applied = true;
  tls.DEFAULT_MIN_VERSION = MIN_VERSION;
  tls.DEFAULT_ECDH_CURVE = DEFAULT_GROUPS;
  // net publishes each socket it connects; a TLS socket opened by tls.connect (fetch, https, ws) is one.
  subscribe("net.client.socket", (message) => {
    const socket = (message as { socket?: unknown }).socket;
    if (!(socket instanceof tls.TLSSocket)) return;
    // Before the caller's connect callback, which may end the socket at once (then no group is left to read).
    socket.prependOnceListener("secureConnect", () => {
      const host = (socket as TLSSocket & { servername?: string }).servername || socket.remoteAddress || "?";
      checkGroup(socket, host);
    });
  });
}
