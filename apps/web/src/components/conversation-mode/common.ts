/** Timings, the phase type and the end sound of the conversation mode, shared with its parts without a cycle. */

/**
 * A turn in the conversation mode: a pause this long ends it. The wait starts once the AI has
 * finished speaking. People think before they answer, and end the mode themselves: only after two
 * and a half minutes without a word does it ask whether they are still there, and it ends 45
 * seconds later, with a sound (ADR 0212, 0219 addendum).
 */
export const TURN = { pauseMs: 1200, waitMs: 150_000, maxMs: 60_000, minSpeechMs: 400 };
/** How long the mode waits for an answer after asking whether the person is still there. */
export const STILL_THERE_MS = 45_000;

/** Two falling tones: the conversation mode ended, or its voice went quiet (heard, not only shown). */
export function chime() {
  try {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    [660, 440].forEach((hz, i) => {
      const at = ctx.currentTime + i * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.15, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.17);
    });
    setTimeout(() => void ctx.close().catch(() => {}), 600);
  } catch {
    // Without sound the note still says it.
  }
}
/** While the AI speaks, only louder speech counts (its own voice may come back through the microphone). */
export const OVER_VOICE = 4;

/** Where the conversation mode stands: off, opening the microphone, or in one of a turn's three steps. */
export type Phase = "off" | "starting" | "listening" | "thinking" | "speaking";

/** How often a live conversation reports its minutes while it runs (so a closed tab still counts). */
export const LIVE_REPORT_MS = 60_000;
