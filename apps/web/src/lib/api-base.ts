/**
 * Where the browser finds the API: NEXT_PUBLIC_API_URL when set. Otherwise derived from the page's
 * address, so one build works everywhere:
 *   academy.example.com      → https://api.academy.example.com (same scheme)
 *   localhost / an IP address → port 4000 on that host (development, a bare server)
 */
export function apiUrlFor(protocol: string, hostname: string): string {
  // location.hostname keeps IPv6 brackets ("[::1]").
  const isLocalOrIp =
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    /^[\d.]+$/.test(hostname) ||
    hostname.startsWith("[");
  return isLocalOrIp ? `${protocol}//${hostname}:4000` : `${protocol}//api.${hostname}`;
}

function defaultApiUrl(): string {
  const portal =
    typeof document !== "undefined"
      ? document.querySelector<HTMLMetaElement>('meta[name="academy-api"]')?.content
      : null;
  if (portal) return portal;
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (typeof window === "undefined") return "http://localhost:4000";
  return apiUrlFor(window.location.protocol, window.location.hostname);
}
const DEFAULT_API_URL = defaultApiUrl();
const CELL_KEY = "academy.apiUrl";
/**
 * The configured address, kept for the video editor (public/editor, a page of its own without this
 * app's metadata and build settings): it calls the same API as the portal. Like the
 * cell above, the server's address and nothing about the person; not taken from a link, so no
 * address can send the editor to another server.
 */
export const PORTAL_API_KEY = "academy.portalApi";
try {
  if (typeof window !== "undefined") localStorage.setItem(PORTAL_API_KEY, DEFAULT_API_URL);
} catch {
  /* storage blocked (private mode): not kept */
}
const toWs = (url: string) => url.replace(/^http/, "ws") + "/v1/realtime";

function storedCell(): string | null {
  try {
    return typeof window === "undefined" ? null : localStorage.getItem(CELL_KEY);
  } catch {
    return null;
  }
}

/**
 * Base URL of the API cell serving the signed-in organisation (HLD §20).
 * Starts at the configured entry cell; a 421 from it names the right cell,
 * which is remembered so later visits go there directly. Live bindings:
 * importers always see the current value.
 */
export let API_URL = storedCell() ?? DEFAULT_API_URL;
export let WS_URL = toWs(API_URL);

export function setApiUrl(url: string | null) {
  API_URL = url ?? DEFAULT_API_URL;
  WS_URL = toWs(API_URL);
  try {
    if (url && url !== DEFAULT_API_URL) localStorage.setItem(CELL_KEY, url);
    else localStorage.removeItem(CELL_KEY);
  } catch {
    /* storage blocked (private mode): not kept */
  }
}

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The full error body, for errors that carry data (e.g. organisations to choose from). */
    readonly details?: unknown,
  ) {
    super(message);
  }
}
