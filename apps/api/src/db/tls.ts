import { readFileSync } from "node:fs";
import { checkServerIdentity, type ConnectionOptions, type PeerCertificate } from "node:tls";

/**
 * TLS to a database server of its own (ADR 0428): its CA is trusted by the two clients that talk to
 * it, PostgreSQL and Redis, and by nothing else. NODE_EXTRA_CA_CERTS would make that CA good for
 * every outgoing connection of the process (Stripe, AI providers, mail, OIDC): whoever took the db
 * machine's CA key could then intercept all of them.
 *
 * host: the address the certificate must name. postgres.js upgrades its own socket and passes no
 * host for an IP address, so Node picks the name itself: "localhost" up to 26.13, the address the
 * socket connected to from 26.14 on. With the host given it is checked against that address on every
 * Node (the db role's certificate carries it as an IP SAN). ioredis passes the host itself (it goes
 * before the socket's), so there it may be left out.
 *
 * Without a file: undefined, and the URL alone decides (sslmode=…, redis:// or rediss://).
 */
export function caTls(file: string | undefined, host?: string): ConnectionOptions | undefined {
  if (!file) return undefined;
  // Read once at start: a missing or unreadable file stops the process with its name, not later.
  const ca = readFileSync(file, "utf8");
  if (!ca.includes("-----BEGIN CERTIFICATE-----")) throw new Error(`${file} is not a PEM certificate`);
  // Only this CA, and the certificate's name or address checked against the host connected to.
  const options: ConnectionOptions = { ca, rejectUnauthorized: true };
  if (host) options.checkServerIdentity = (_name: string, cert: PeerCertificate) => checkServerIdentity(host, cert);
  return options;
}

/** The host of a postgres:// URL (a bracketed IPv6 address without its brackets), or undefined. */
export function urlHost(url: string): string | undefined {
  try {
    const host = new URL(url).hostname;
    return host.replace(/^\[(.*)\]$/, "$1") || undefined;
  } catch {
    return undefined;
  }
}
