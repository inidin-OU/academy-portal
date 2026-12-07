// The video player's Media Session: what the phone's lock screen and the media keys show and do (title, course,
// play and pause, skip and seek), bound to one media element for one film.
import type { VideoDetail } from "@academy/contracts";
import { apiUrl } from "@/lib/api";

/** What the lock screen names the film: the lesson, and its course. */
export interface MediaNames {
  title: string | undefined;
  album: string | undefined;
}

/**
 * Binds the Media Session to `el` playing `video` (title, artwork, play state, position, actions); returns the
 * function that unbinds it again.
 */
export function bindMediaSession(el: HTMLMediaElement, video: VideoDetail, { title, album }: MediaNames) {
  const session = navigator.mediaSession;
  const art = video.thumbnailUrl ?? video.waveformUrl;
  const position = () => {
    if (!Number.isFinite(el.duration) || el.duration <= 0) return;
    try {
      session.setPositionState({
        duration: el.duration,
        playbackRate: el.playbackRate || 1,
        position: Math.min(el.currentTime, el.duration),
      });
    } catch {
      // Some browsers refuse a position while the stream is still loading.
    }
  };
  const playing = () => {
    session.metadata = new MediaMetadata({
      title: title ?? video.title ?? video.originalFilename,
      album: album ?? "",
      artwork: art ? [{ src: apiUrl(art) }] : [],
    });
    session.playbackState = "playing";
    position();
  };
  const paused = () => {
    session.playbackState = "paused";
    position();
  };
  const seek = (to: number) => {
    el.currentTime = Math.max(0, Math.min(Number.isFinite(el.duration) ? el.duration : to, to));
    position();
  };
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ["play", () => void el.play()],
    ["pause", () => el.pause()],
    ["seekbackward", (d) => seek(el.currentTime - (d.seekOffset ?? 10))],
    ["seekforward", (d) => seek(el.currentTime + (d.seekOffset ?? 10))],
    ["seekto", (d) => d.seekTime !== undefined && seek(d.seekTime)],
  ];
  for (const [action, handler] of handlers) {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // An action this browser doesn't know.
    }
  }
  el.addEventListener("play", playing);
  el.addEventListener("pause", paused);
  el.addEventListener("ratechange", position);
  el.addEventListener("seeked", position);
  return () => {
    el.removeEventListener("play", playing);
    el.removeEventListener("pause", paused);
    el.removeEventListener("ratechange", position);
    el.removeEventListener("seeked", position);
    for (const [action] of handlers) {
      try {
        session.setActionHandler(action, null);
      } catch {
        // As above.
      }
    }
    session.metadata = null;
    session.playbackState = "none";
  };
}
