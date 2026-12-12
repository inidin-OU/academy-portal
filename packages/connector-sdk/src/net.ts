// A connector's reach: public https addresses only, checked when the socket connects, over post-quantum TLS.
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";
import { ConnectorError } from "@academy/connector-protocol";
import { thirdPartyTls } from "@academy/pq-tls";

// Binary address ranges, so every spelling counts: ::ffff:7f00:1 is 127.0.0.1 too.
const privateV4 = new BlockList();
for (const [ip, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  privateV4.addSubnet(ip, prefix, "ipv4");
}
// Of IPv6 only global unicast is public, minus documentation, 6to4 and the like; mapped IPv4 lies outside it.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const specialV6 = new BlockList();
for (const [ip, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  specialV6.addSubnet(ip, prefix, "ipv6");

/** An address in a private, loopback, link-local, shared or multicast range, however it is written. */
export const isPrivateAddress = (ip: string): boolean =>
  isIP(ip) === 4
    ? privateV4.check(ip, "ipv4")
    : isIP(ip) !== 6 || !globalV6.check(ip, "ipv6") || specialV6.check(ip, "ipv6");

/**
 * Where a connector may reach. One running at the organisation reaches its own network (that is
 * its purpose); one the portal runs must not be pointed at the portal's network, so it reaches
 * public https addresses only, checked again on every connection and every redirect.
 */
export interface Reach {
  publicOnly: boolean;
}

export async function checkReach(raw: string, reach: Reach): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConnectorError("settings_invalid", `${raw} isn't a valid address`);
  }
  if (!reach.publicOnly) return url;
  if (url.protocol !== "https:") throw new ConnectorError("settings_invalid", "the address must start with https://");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addresses.length) throw new ConnectorError("source_unreachable", `${host} could not be resolved`);
  if (addresses.some(isPrivateAddress)) throw new ConnectorError("settings_invalid", `${host} isn't a public address`);
  return url;
}

/** The lookup for public-only reach: a name that points inward by the time the socket connects is refused then. */
function publicLookup(hostname: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) {
  dnsLookup(hostname, { all: true }, (err, list: LookupAddress[]) => {
    if (err) return cb(err);
    if (list.some((a) => isPrivateAddress(a.address)))
      return cb(Object.assign(new Error(`${hostname} isn't a public address`), { code: "EPRIVATE" }));
    if (options.all) return cb(null, list);
    cb(null, list[0]!.address, list[0]!.family);
  });
}
// TLS 1.3, the post-quantum hybrid first (the portal's ADR 0610).
const publicAgent = new https.Agent(thirdPartyTls({ keepAlive: true, lookup: publicLookup as never }));

/** One request through the checked lookup, answered like fetch (no redirects followed). */
async function publicRequest(url: URL, init: RequestInit): Promise<Response> {
  const request = new Request(url, init);
  const body = request.body ? Buffer.from(await request.arrayBuffer()) : undefined;
  const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: request.method,
        headers: { ...Object.fromEntries(request.headers), ...(body ? { "content-length": String(body.length) } : {}) },
        agent: publicAgent,
        ...(init.signal ? { signal: init.signal } : {}),
      },
      resolve,
    );
    req.on("error", (err) => reject(new ConnectorError("source_unreachable", err.message)));
    req.end(body);
  });
  const headers = new Headers();
  for (let i = 0; i < res.rawHeaders.length; i += 2) headers.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!);
  const status = res.statusCode ?? 502;
  const empty = status === 204 || status === 205 || status === 304;
  if (empty) res.resume();
  return new Response(empty ? null : (Readable.toWeb(res) as ReadableStream), {
    status,
    statusText: res.statusMessage ?? "",
    headers,
  });
}

/** fetch that checks every address it goes to, following at most five redirects itself. */
export async function reachFetch(raw: string, init: RequestInit, reach: Reach): Promise<Response> {
  let url = await checkReach(raw, reach);
  for (let hop = 0; hop < 6; hop++) {
    const res = reach.publicOnly
      ? await publicRequest(url, { ...init, redirect: "manual" })
      : await fetch(url, { ...init, redirect: "manual" });
    if (res.status < 300 || res.status >= 400 || !res.headers.get("location")) return res;
    await res.body?.cancel();
    // Credentials don't follow a redirect to another host (e.g. a pre-signed download URL).
    const next = new URL(res.headers.get("location")!, url);
    if (next.host !== url.host)
      init = {
        ...init,
        headers: Object.fromEntries(
          Object.entries((init.headers ?? {}) as Record<string, string>).filter(
            ([k]) => k.toLowerCase() !== "authorization",
          ),
        ),
      };
    url = await checkReach(next.toString(), reach);
  }
  throw new ConnectorError("source_unreachable", "too many redirects");
}
