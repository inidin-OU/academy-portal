// Listening for one utterance on the microphone, for dictation and the conversation mode.
import { downsample, levelOf, SPEECH_LEVEL, tapTrack, wav, type MicTap } from "./audio-capture";

/**
 * One thing a person says into the microphone (ADR 0193, 0202): it ends after a pause once they
 * spoke, when nothing was said for a while, at a length limit, or when stopped. Shared by dictation
 * and the conversation mode.
 */
export interface UtteranceOptions {
  /** A pause this long after speaking ends it. */
  pauseMs: number;
  /** Nothing said this long: it ends empty. */
  waitMs: number;
  /** At most this long from the first word. */
  maxMs: number;
  /** Whether the wait counts now (the conversation mode: not while the AI still speaks, ADR 0212). */
  waiting?: () => boolean;
  /** Less speech than this counts as nothing (a cough). */
  minSpeechMs: number;
  /** Louder than this counts as speech (higher while the AI itself speaks, against its echo); asked anew for each block. */
  level?: number | (() => number);
  /** Each block of samples as it comes (real-time recognition streams them on). */
  onFrame?: (frame: Float32Array, rate: number) => void;
  /** About ten times a second: how loud it is now, 0–1. */
  onLevel?: (level: number) => void;
  /** As soon as speech starts (the conversation mode stops the AI's voice then). */
  onSpeech?: () => void;
}

/** A running utterance: its result once it ends, and a way to end it now. */
export interface Utterance {
  /** 16 kHz WAV of what was said, or null when nothing was. */
  done: Promise<Blob | null>;
  /** Ends it now (with what was said so far). */
  stop: () => void;
}

/** Kept from just before speech starts, so the first syllable isn't cut. */
const PRE_ROLL_MS = 300;

/** Listens on a microphone track until the person has said something and paused. Null where the browser can't. */
export async function listenUtterance(track: MediaStreamTrack, opts: UtteranceOptions): Promise<Utterance | null> {
  const frames: Float32Array[] = [];
  let rate = 48_000;
  let elapsedMs = 0;
  let waitedMs = 0;
  let talkMs = 0;
  let speechMs = 0;
  let quietMs = 0;
  let shownAt = 0;
  let spoke = false;
  let finished = false;
  let tap: MicTap | null = null;
  let resolve!: (b: Blob | null) => void;
  const done = new Promise<Blob | null>((r) => (resolve = r));
  const threshold = () => (typeof opts.level === "function" ? opts.level() : (opts.level ?? SPEECH_LEVEL));

  const finish = () => {
    if (finished) return;
    finished = true;
    tap?.close();
    resolve(speechMs >= opts.minSpeechMs ? wav(downsample(frames, rate)) : null);
  };

  tap = await tapTrack(track, (frame) => {
    if (finished) return;
    const ms = (frame.length / rate) * 1000;
    const level = levelOf(frame);
    frames.push(frame);
    opts.onFrame?.(frame, rate);
    elapsedMs += ms;
    if (spoke) talkMs += ms;
    else if (opts.waiting?.() ?? true) waitedMs += ms;
    const limit = threshold();
    // Before the first word only a short lead-in is kept: silence isn't sent (nor counted).
    if (!spoke && level <= limit) trimLeadIn(frames, rate);
    if (level > limit) {
      speechMs += ms;
      quietMs = 0;
      if (!spoke && speechMs >= Math.min(200, opts.minSpeechMs)) {
        spoke = true;
        opts.onSpeech?.();
      }
    } else quietMs += ms;
    if (elapsedMs - shownAt > 100) {
      shownAt = elapsedMs;
      opts.onLevel?.(Math.min(1, level / (limit * 6)));
    }
    if (
      (speechMs >= opts.minSpeechMs && quietMs >= opts.pauseMs) ||
      (!spoke && waitedMs >= opts.waitMs) ||
      talkMs >= opts.maxMs
    )
      finish();
  });
  if (!tap) return null;
  rate = tap.rate;
  return { done, stop: finish };
}

/** Drops the oldest frames (in place) so that a lead-in of just over PRE_ROLL_MS stays before the first word. */
function trimLeadIn(frames: Float32Array[], rate: number) {
  let kept = 0;
  for (let i = frames.length - 1; i >= 0; i--) {
    kept += (frames[i]!.length / rate) * 1000;
    if (kept > PRE_ROLL_MS) {
      frames.splice(0, i);
      break;
    }
  }
}

/** The microphone, with the browser's echo cancellation (the AI's own voice must not count as speech). */
export function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}
