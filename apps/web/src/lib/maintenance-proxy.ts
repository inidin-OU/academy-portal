/*
 * Whether a maintenance window locks the portal now (ADR 0284), for proxy.ts: then every page is the
 * maintenance page, before any of the portal's own HTML goes out. Asked of the API on this server
 * over its loopback address (ACADEMY_INTERNAL_API_URL, as lib/portal-server.ts does; never the
 * public address, which the web app's server can't derive from its own host), at most every 5
 * seconds. When the API can't be reached the last answer holds (nginx shows its own maintenance page
 * when the API is gone).
 */
const EVERY_MS = 5_000;

/** Set by proxy.ts while the portal is locked; the rewrite in next.config.mjs then shows /maintenance. */
export const MAINTENANCE_HEADER = "x-academy-maintenance";
let known: { at: number; locked: boolean } | null = null;

export const internalApiUrl = () =>
  (process.env.ACADEMY_INTERNAL_API_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");

export async function lockedNow(now = Date.now()): Promise<boolean> {
  if (known && now - known.at < EVERY_MS) return known.locked;
  let locked = known?.locked ?? false;
  try {
    const res = await fetch(`${internalApiUrl()}/v1/public/maintenance`, {
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });
    if (res.ok) locked = ((await res.json()) as { phase?: string }).phase === "locked";
  } catch {
    // Unreachable: the last answer holds.
  }
  known = { at: now, locked };
  return locked;
}

/** For the tests: forget the last answer. */
export function forgetLock() {
  known = null;
}
