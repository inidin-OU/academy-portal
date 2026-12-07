import { apiUrlFor } from "./api-base";
import { internalApiUrl } from "./maintenance-proxy";

/*
 * Our servers the browser may connect to (ADR 0334), for proxy.ts's connect-src: what the API names
 * in the portal context for this host (its cells, the media server, the relay nodes), asked over the
 * loopback address at most every 30 seconds per host, plus the API's address as the page derives it
 * (lib/api-base.ts). When the API can't be asked the last answer holds.
 */
const EVERY_MS = 30_000;
/** Hosts remembered at most (the Host header is the visitor's): beyond, the list starts afresh. */
const MAX_HOSTS = 200;
const known = new Map<string, { at: number; urls: string[] }>();

export async function connectUrls(protocol: string, host: string, now = Date.now()): Promise<string[]> {
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  const derived = [process.env.NEXT_PUBLIC_API_URL, apiUrlFor(protocol, hostname)].filter((u): u is string =>
    Boolean(u),
  );
  const hit = known.get(hostname);
  if (hit && now - hit.at < EVERY_MS) return [...derived, ...hit.urls];
  let urls = hit?.urls ?? [];
  try {
    const res = await fetch(`${internalApiUrl()}/v1/portal/context?host=${encodeURIComponent(hostname)}`, {
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });
    if (res.ok) {
      const context = (await res.json()) as { apiUrl?: unknown; connectUrls?: unknown };
      urls = [context.apiUrl, ...(Array.isArray(context.connectUrls) ? context.connectUrls : [])].filter(
        (u): u is string => typeof u === "string",
      );
    }
  } catch {
    // Unreachable: the last answer holds.
  }
  if (known.size >= MAX_HOSTS && !known.has(hostname)) known.clear();
  known.set(hostname, { at: now, urls });
  return [...derived, ...urls];
}

/** For the tests: forget what was learned. */
export function forgetConnectUrls() {
  known.clear();
}
