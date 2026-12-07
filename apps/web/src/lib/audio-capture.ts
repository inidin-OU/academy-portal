/**
 * Microphone audio as speech recognition wants it: 16 kHz mono WAV. Shared by live captions and
 * dictation (ADR 0193). The samples are collected off the main thread by a small audio worklet.
 */

/** Registers "mic-tap": posts each block of the microphone's samples to the page. */
const TAP = `class Tap extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
}
registerProcessor("mic-tap", Tap);`;

export const SPEECH_RATE = 16_000;
/** Louder than this (RMS) counts as speech. */
export const SPEECH_LEVEL = 0.012;

/** The loudness (RMS) of a block of samples. */
export function levelOf(frame: Float32Array): number {
  let sum = 0;
  for (const s of frame) sum += s * s;
  return Math.sqrt(sum / Math.max(1, frame.length));
}

export function wav(samples: Float32Array, rate: number = SPEECH_RATE): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const text = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([buffer], { type: "audio/wav" });
}

/** To 16 kHz, averaging the samples each output sample covers. */
export function downsample(chunks: Float32Array[], from: number): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.length;
  }
  if (from === SPEECH_RATE) return all;
  const ratio = from / SPEECH_RATE;
  const out = new Float32Array(Math.floor(total / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(total, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += all[j]!;
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export interface MicTap {
  /** The context's sample rate (the blocks come in it). */
  rate: number;
  close(): void;
}

/**
 * Taps an audio track: `onFrame` gets each block of samples (silenced on the way out, so nothing
 * is played back). Null where the browser has no audio worklets.
 */
export async function tapTrack(
  track: MediaStreamTrack,
  onFrame: (frame: Float32Array) => void,
): Promise<MicTap | null> {
  if (typeof AudioWorkletNode === "undefined") return null;
  const ctx = new AudioContext();
  // Browsers may hold audio back until the page was interacted with: start on the next click.
  const resume = () => void ctx.resume().catch(() => {});
  resume();
  document.addEventListener("pointerdown", resume);
  const url = URL.createObjectURL(new Blob([TAP], { type: "application/javascript" }));
  let node: AudioWorkletNode | null = null;
  const close = () => {
    document.removeEventListener("pointerdown", resume);
    node?.disconnect();
    void ctx.close().catch(() => {});
    URL.revokeObjectURL(url);
  };
  try {
    await ctx.audioWorklet.addModule(url);
  } catch {
    close();
    return null;
  }
  const source = ctx.createMediaStreamSource(new MediaStream([track]));
  node = new AudioWorkletNode(ctx, "mic-tap");
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(node).connect(mute).connect(ctx.destination);
  node.port.onmessage = (e: MessageEvent<Float32Array>) => onFrame(e.data);
  return { rate: ctx.sampleRate, close };
}
