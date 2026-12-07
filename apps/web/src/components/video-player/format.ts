/**
 * Plain helpers of the video player's parts: how a time is written, and the playback speeds. Their own module so
 * the parts need not import the player; the player re-exports formatTime for the screens that use it.
 */

/** The playback speeds a learner can choose. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

/** A time in milliseconds as m:ss, or h:mm:ss from an hour on. */
export const formatTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};
