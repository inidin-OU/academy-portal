import { API_URL } from "./api-base";
import { isSessionHandle } from "./session-slot";

/**
 * Providers' preview pictures and sounds (avatars, voices, stock photos) come from our API's media
 * proxy, for signed-in people only (ADR 0336, LR4b). A picture or audio element can't send the bearer
 * token, so they are fetched with it and shown from a `blob:` address. This module holds the part
 * without React: which addresses are ours, the fetch, and a small cache per session.
 */

const PROXY_PATH = "/v1/media-proxy/";

/** Whether `url` is one of our media proxy addresses: only these get the bearer token. */
export function isProxiedMedia(url: string | null | undefined, apiUrl: string = API_URL): url is string {
  return (
    typeof url === "string" &&
    url.startsWith(`${apiUrl}${PROXY_PATH}`) &&
    /^[A-Za-z0-9_-]{43}$/.test(url.slice(apiUrl.length + PROXY_PATH.length))
  );
}

/**
 * Our own covers, profile photos and lesson pictures (ADR 0337): signed in only too. On the portal's own domain the
 * media cookie lets an `<img>` load them; on an organisation's own portal domain the API is another
 * site and the cookie (SameSite=Strict) doesn't go along, so they are fetched with the token as well.
 */
const OWN_MEDIA =
  /^\/v1\/(covers\/[0-9a-f-]{36}\/[0-9a-f-]{36}|avatars\/[0-9a-f-]{36}\/[0-9a-f-]{36})\/[A-Za-z0-9_-]{16,}\.(jpg|png|webp)$/;
/** The pictures in a course's lessons (ADR 0409, 0562), at `/v1/lesson-pictures/{organisation}/{course}/{name}.png|jpg`. */
export const LESSON_PICTURE = /^\/v1\/lesson-pictures\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{16}\.(png|jpg)$/;
/** The operator's mascot (ADR 0365): its files by the set's version and the manifest's name. */
const MASCOT_MEDIA = /^\/v1\/mascot\/files\/[a-z0-9]{1,24}\/[a-z0-9.-]{1,80}\.(webp|png|webm)$/;
/** An organisation's blocked mascot files, for its global administrators' preview only (ADR 0375). */
const BLOCKED_MASCOT_MEDIA =
  /^\/v1\/admin\/organisation\/mascot\/blocked-files\/[a-z0-9]{1,24}\/[a-z0-9.-]{1,80}\.(webp|png|webm)$/;
export function isOwnMedia(url: string | null | undefined, apiUrl: string = API_URL): url is string {
  if (typeof url !== "string" || !url.startsWith(`${apiUrl}/`)) return false;
  const path = url.slice(apiUrl.length);
  return (
    OWN_MEDIA.test(path) ||
    LESSON_PICTURE.test(path) ||
    ((MASCOT_MEDIA.test(path) || BLOCKED_MASCOT_MEDIA.test(path)) && !path.includes(".."))
  );
}

/** Whether `url` is fetched with the bearer token: our media proxy, our covers and profile photos. */
export const isSignedInMedia = (url: string | null | undefined, apiUrl: string = API_URL): url is string =>
  isProxiedMedia(url, apiUrl) || isOwnMedia(url, apiUrl);

export type MediaFetch = (url: string, init: RequestInit) => Promise<Response>;

/** At most this many files are kept, and at most this many bytes (the files themselves, not their addresses). */
const MAX_ENTRIES = 300;
const MAX_BYTES = 48 * 1024 * 1024;

/** Whose files these are: the person and organisation of the token, so a token refresh keeps them and another sign-in doesn't. */
function ownerOf(token: string): string {
  try {
    const c = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as {
      sub?: string;
      tid?: string;
    };
    return `${c.sub ?? ""}|${c.tid ?? ""}`;
  } catch {
    return token;
  }
}

let owner: string | null = null;
const cache = new Map<string, { blob: Promise<Blob>; size: number }>();
let bytes = 0;

function drop(key: string) {
  const e = cache.get(key);
  if (!e) return;
  bytes -= e.size;
  cache.delete(key);
}

/** The addresses whose files said a model made them. */
const aiMade = new Set<string>();
/** Whether the file at `url`, fetched in this session, said a model made it. */
export const isAiMadeMedia = (url: string): boolean => aiMade.has(url);

/** Forgets every file (on sign-out, or another account). */
export function forgetSignedInMedia() {
  aiMade.clear();
  cache.clear();
  bytes = 0;
  owner = null;
}

/**
 * The file behind one of our proxy addresses, fetched with the bearer token, from the cache when
 * it was fetched before in this session. Fails for other addresses (they are never fetched with the
 * token) and for any answer but 200.
 */
export function signedInMediaBlob(
  url: string,
  token: string,
  fetchImpl: MediaFetch = (u, init) => fetch(u, init),
  apiUrl: string = API_URL,
): Promise<Blob> {
  if (!isSignedInMedia(url, apiUrl)) return Promise.reject(new Error("not one of our signed-in media addresses"));
  const who = ownerOf(token);
  if (owner !== who) {
    forgetSignedInMedia();
    owner = who;
  }
  const hit = cache.get(url);
  if (hit) {
    // Most recently used last.
    cache.delete(url);
    cache.set(url, hit);
    return hit.blob;
  }
  // A handle needs its cookie (ADR 0371); a token goes without any.
  const blob = fetchImpl(url, {
    headers: { authorization: `Bearer ${token}` },
    credentials: isSessionHandle(token) ? "include" : "omit",
    referrerPolicy: "no-referrer",
  }).then(async (res) => {
    if (!res.ok) throw new Error(`media proxy answered ${res.status}`);
    // A model made it (ADR 0317, 0562): the picture is shown with the mark.
    if (res.headers.get("x-ai-generated") === "1") aiMade.add(url);
    return res.blob();
  });
  const entry = { blob, size: 0 };
  cache.set(url, entry);
  blob.then(
    (b) => {
      // Still the same session and entry: count it, and make room.
      if (cache.get(url) !== entry) return;
      entry.size = b.size;
      bytes += b.size;
      while (cache.size > MAX_ENTRIES || (bytes > MAX_BYTES && cache.size > 1)) drop(cache.keys().next().value!);
    },
    // A failure isn't kept: the next showing asks again.
    () => {
      if (cache.get(url) === entry) drop(url);
    },
  );
  return blob;
}
