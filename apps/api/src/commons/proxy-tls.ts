/**
 * TLS through the platform's proxy tunnel (ADR 0169): TLS 1.3 with the post-quantum hybrid first
 * (ADR 0610). A socket upgraded with `tls.connect({ socket })` isn't seen by the process-wide watch,
 * so it is watched here and a fallback to plain X25519 is logged with the host.
 */

import { isIP, type Socket } from "node:net";
import tls from "node:tls";
import { thirdPartyTls, watchGroup } from "@academy/pq-tls";

/** Starts TLS to `host` over the proxy's open tunnel `socket`, trusting `ca` too when given. */
export function proxyTls(socket: Socket, host: string, ca?: string): tls.TLSSocket {
  const options = { socket, host, servername: isIP(host) ? undefined : host, ...(ca ? { ca } : {}) };
  return watchGroup(tls.connect(thirdPartyTls(options)), host);
}
