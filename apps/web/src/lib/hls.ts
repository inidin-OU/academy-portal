/**
 * What a stream address shows, without its signature: the same for every newly signed address of
 * the same file (`/v1/media/{token}/…`, the token's payload naming the file). Players attach again
 * only when this changes, not for each new address, which would start the film again.
 */
export function streamIdentity(url: string): string {
  const m = /\/v1\/media\/([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+(\/.*)$/.exec(url);
  if (!m) return url;
  try {
    const claims = JSON.parse(atob(m[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { a?: string; t?: string };
    return claims.a ? `media:${claims.t ?? ""}:${claims.a}${m[2]}` : url;
  } catch {
    return url;
  }
}

import { API_URL } from "./api-base";
import { currentMediaToken } from "./media-session";
import { needsMediaPass, passUrl } from "./media-pass";
import { isSessionHandle } from "./session-slot";

/**
 * hls.js's request setup: playlists and segments from our API carry the session's bearer token
 * (ADR 0337: media need signing in). Other addresses never get it.
 */
export function withSession(
  xhr: Pick<XMLHttpRequest, "setRequestHeader"> & { withCredentials?: boolean },
  url: string,
  token: string | null = currentMediaToken(),
  apiUrl: string = API_URL,
) {
  if (!token || !url.startsWith(`${apiUrl}/v1/media/`)) return;
  xhr.setRequestHeader("authorization", `Bearer ${token}`);
  // A handle needs its cookie (ADR 0371).
  if (isSessionHandle(token)) xhr.withCredentials = true;
}

/**
 * The address the browser's own HLS player loads: as it is where the media cookie goes, else (an
 * organisation's own domain) with a pass for the film's folder, which its playlists and segments
 * share (lib/media-pass.ts).
 */
export async function nativeSource(
  src: string,
  token: string | null = currentMediaToken(),
  apiUrl: string = API_URL,
): Promise<string> {
  const film = src.startsWith(`${apiUrl}/v1/media/`)
    ? /^(\/v1\/media\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\/)/.exec(src.slice(apiUrl.length))
    : null;
  if (!token || !film || !needsMediaPass(apiUrl)) return src;
  return passUrl(token, src, film[1], undefined, apiUrl).catch(() => src);
}

/**
 * Plays an HLS stream in a video element and returns how to stop it.
 *
 * hls.js comes first wherever Media Source Extensions exist (also iPhones with iOS 17.1 and later,
 * through ManagedMediaSource), and the browser's own HLS player only where they don't (older
 * iPhones), which can't send the token and goes by the media cookie. Asking canPlayType first is
 * not enough: recent Chrome answers "maybe" for HLS, but its built-in player stopped our streams after
 * a couple of seconds.
 */
export async function attachHls(
  video: HTMLMediaElement,
  src: string,
  opts: { capToPlayerSize?: boolean; onFatal?: () => void; onUnsupported?: () => void } = {},
): Promise<() => void> {
  const { default: Hls } = await import("hls.js");
  if (Hls.isSupported()) {
    const hls = new Hls({
      capLevelToPlayerSize: opts.capToPlayerSize ?? true,
      xhrSetup: (xhr, url) => withSession(xhr, url),
    });
    hls.loadSource(src);
    hls.attachMedia(video);
    if (opts.onFatal) hls.on(Hls.Events.ERROR, (_e, data) => data.fatal && opts.onFatal!());
    return () => hls.destroy();
  }
  if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = await nativeSource(src);
    return () => {
      video.removeAttribute("src");
      video.load();
    };
  }
  opts.onUnsupported?.();
  return () => {};
}
