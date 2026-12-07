import type { MouseEvent } from "react";
import { API_URL } from "./api-base";
import { sessionHeaders } from "./session-slot";

/**
 * Media passes (organisations' own portal domains): the media cookie (ADR 0337) is SameSite=Strict,
 * so the browser sends it to the API only from the portal's own site. On an organisation's own
 * domain the API is another site, and what the browser loads by itself (the audio player, a download
 * link, a native HLS player) would go without a session. There the app asks the API for a pass: an
 * address prefix for one media path (or the paths under it) of this sign-in, good for an hour at most.
 */

/** Whether the media cookie reaches the API from a page on `host`: the API is the page's host or below it. */
export function cookieReachesApi(apiUrl: string, host: string): boolean {
  try {
    const api = new URL(apiUrl).hostname;
    return api === host || api.endsWith(`.${host}`);
  } catch {
    return false;
  }
}

/** Whether this page needs passes for media the browser loads by itself. */
export const needsMediaPass = (apiUrl: string = API_URL): boolean =>
  typeof window !== "undefined" && !cookieReachesApi(apiUrl, window.location.hostname);

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The API path of a media address (relative, or absolute on the API). */
const pathOf = (url: string, apiUrl: string) => (url.startsWith(apiUrl) ? url.slice(apiUrl.length) : url);

/**
 * The address of the media `url` with a pass of this session for `boundTo`: the path itself by
 * default, or a prefix ending in "/" (a film's playlists and segments).
 */
export async function passUrl(
  token: string,
  url: string,
  boundTo?: string,
  fetchImpl: Fetch = (u, i) => fetch(u, i),
  apiUrl: string = API_URL,
): Promise<string> {
  const path = pathOf(url, apiUrl);
  const res = await fetchImpl(`${apiUrl}/v1/media-passes`, {
    method: "POST",
    // A handle needs its cookie (ADR 0371).
    credentials: "include",
    headers: { ...sessionHeaders(token), "content-type": "application/json" },
    body: JSON.stringify({ paths: [boundTo ?? path] }),
  });
  if (!res.ok) throw new Error(`media pass answered ${res.status}`);
  const { prefixes } = (await res.json()) as { prefixes: string[] };
  return `${apiUrl}${prefixes[0]}${path}`;
}

/** The address an element loads by itself: as it is where the cookie goes, with a pass elsewhere. */
export async function playableUrl(token: string, url: string, apiUrl: string = API_URL): Promise<string> {
  return needsMediaPass(apiUrl) ? passUrl(token, url, undefined, undefined, apiUrl) : `${apiUrl}${pathOf(url, apiUrl)}`;
}

/** onClick of a download link: where the cookie doesn't go, the download goes through a pass. */
export function downloadThroughPass(token: string | null | undefined, url: string) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    if (!token || !needsMediaPass()) return;
    e.preventDefault();
    void passUrl(token, url).then(
      (address) => window.location.assign(address),
      () => {},
    );
  };
}
