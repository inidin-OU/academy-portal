import { API_URL } from "./api-base";

/**
 * The media cookie (ADR 0337): pictures, films, downloads and learning content need the session.
 * Where the browser loads them itself (`<img>`, a native HLS player, a download link) it can't send
 * the bearer token, so the API sets an httpOnly cookie for its media paths, tied to this sign-in and
 * good for at most an hour. This keeps it fresh while someone is signed in and closes it when they
 * sign out. hls.js sends the bearer token itself (lib/hls.ts reads it here).
 */

/** Renewed well before the hour is over. */
export const MEDIA_SESSION_REFRESH_MS = 30 * 60_000;

let current: string | null = null;

/** The current session's token, for players that send it themselves (hls.js). */
export const currentMediaToken = (): string | null => current;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Opens (or renews) the media session for this token. */
export async function openMediaSession(
  token: string,
  fetchImpl: Fetch = (u, i) => fetch(u, i),
  apiUrl: string = API_URL,
): Promise<boolean> {
  try {
    const res = await fetchImpl(`${apiUrl}/v1/media-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      credentials: "include",
    }); // a handle, its cookie goes along (ADR 0371)
    return res.ok;
  } catch {
    return false;
  }
}

/** Closes the media session of this browser: on signing out. */
export async function closeMediaSession(
  fetchImpl: Fetch = (u, i) => fetch(u, i),
  apiUrl: string = API_URL,
): Promise<void> {
  try {
    await fetchImpl(`${apiUrl}/v1/media-session`, { method: "DELETE", credentials: "include" });
  } catch {
    // Offline: the cookie ends within the hour, and with the session.
  }
}

/**
 * Follows the signed-in session: opens the media session when one starts (or another account takes
 * over), renews it every half hour, closes it when nobody is signed in any more. Returns the cleanup.
 */
export function followMediaSession(token: string | null, fetchImpl?: Fetch): () => void {
  const before = current;
  current = token;
  if (!token) {
    if (before) void closeMediaSession(fetchImpl);
    return () => {};
  }
  void openMediaSession(token, fetchImpl);
  const timer = setInterval(() => void openMediaSession(token, fetchImpl), MEDIA_SESSION_REFRESH_MS);
  return () => clearInterval(timer);
}
