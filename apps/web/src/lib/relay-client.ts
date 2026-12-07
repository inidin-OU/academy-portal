/**
 * The browser's side of the live relay (ADR 0334): a live conversation and real-time recognition
 * talk only to a relay node of ours, never to the provider. The API hands out the node's address and
 * a one-time ticket; the node holds the provider's connection. Audio goes as binary frames of PCM16
 * (little-endian, mono) at the session's rate; the provider's events come back as JSON, the model's
 * voice as binary frames.
 */

/** A block of samples at another rate: averaged when it goes down, interpolated when it goes up. */
export function resample(frame: Float32Array, from: number, to: number): Float32Array {
  if (from === to || frame.length === 0) return frame;
  const out = new Float32Array(Math.max(1, Math.floor((frame.length * to) / from)));
  const ratio = from / to;
  if (ratio > 1) {
    for (let i = 0; i < out.length; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(frame.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += frame[j]!;
      out[i] = sum / (end - start);
    }
  } else {
    for (let i = 0; i < out.length; i++) {
      const at = i * ratio;
      const j = Math.floor(at);
      const next = frame[Math.min(frame.length - 1, j + 1)]!;
      out[i] = frame[j]! + (next - frame[j]!) * (at - j);
    }
  }
  return out;
}

/** Samples (−1…1) as PCM16 little-endian. */
export function pcm16(samples: Float32Array): ArrayBuffer {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  samples.forEach((s, i) => view.setInt16(i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return buf;
}

/** PCM16 little-endian as samples (−1…1). */
export function samplesOf(buf: ArrayBuffer): Float32Array {
  const view = new DataView(buf);
  const out = new Float32Array(Math.floor(buf.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

export interface RelayHandlers {
  onEvent?: (event: { type: string; [k: string]: unknown }) => void;
  onAudio?: (pcm: ArrayBuffer) => void;
  /** The connection closed (the node's close code: 4401 ticket, 4408 time, 4429 busy, 4502 provider). */
  onClose?: (code: number) => void;
}

/** Messages kept until the provider is ready (a few seconds of audio). */
const MAX_PENDING = 400;

/** One relayed session: the ticket first, then audio and events. */
export class RelaySocket {
  private ws: WebSocket;
  private pending: (ArrayBuffer | string)[] = [];
  private isReady = false;
  /** Resolves when the node accepted the ticket and the provider is ready; rejects when it closes before. */
  readonly ready: Promise<void>;

  constructor(session: { url: string; ticket: string }, handlers: RelayHandlers) {
    this.ws = new WebSocket(session.url);
    this.ws.binaryType = "arraybuffer";
    this.ready = new Promise<void>((resolve, reject) => {
      this.ws.onopen = () => this.ws.send(JSON.stringify({ type: "ticket", ticket: session.ticket }));
      this.ws.onerror = () => reject(new Error("the live connection failed"));
      this.ws.onclose = (e) => {
        reject(new Error(`the live connection closed (${e.code})`));
        handlers.onClose?.(e.code);
      };
      this.ws.onmessage = (m) => {
        if (typeof m.data !== "string") return handlers.onAudio?.(m.data as ArrayBuffer);
        let event: { type: string; [k: string]: unknown };
        try {
          event = JSON.parse(m.data) as { type: string };
        } catch {
          return;
        }
        if (event.type === "relay.ready") {
          this.isReady = true;
          for (const p of this.pending.splice(0)) this.ws.send(p);
          return resolve();
        }
        handlers.onEvent?.(event);
      };
    });
    this.ready.catch(() => {});
  }

  private out(data: ArrayBuffer | string) {
    if (this.isReady && this.ws.readyState === WebSocket.OPEN) this.ws.send(data);
    else if (this.ws.readyState <= WebSocket.OPEN && this.pending.length < MAX_PENDING) this.pending.push(data);
  }

  sendAudio(pcm: ArrayBuffer) {
    this.out(pcm);
  }

  send(event: object) {
    this.out(JSON.stringify(event));
  }

  close() {
    if (this.ws.readyState <= WebSocket.OPEN) this.ws.close(1000);
  }
}

/**
 * Plays the model's voice (PCM16 at its rate) without gaps, as it streams in. Knows how much of the
 * current answer was heard, so a person who talks over it can tell the model where it stopped.
 */
export class PcmPlayer {
  private ctx: AudioContext;
  private at = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private itemStart: number | null = null;
  private resume = () => void this.ctx.resume().catch(() => {});

  constructor(
    private readonly rate: number,
    private readonly onPlaying: (playing: boolean) => void,
  ) {
    this.ctx = new AudioContext();
    this.resume();
    document.addEventListener("pointerdown", this.resume);
  }

  get playing(): boolean {
    return this.sources.size > 0;
  }

  /** A new answer starts: what is heard of it counts from its first sound. */
  begin() {
    this.itemStart = null;
  }

  push(pcm: ArrayBuffer) {
    const samples = samplesOf(pcm);
    if (!samples.length) return;
    const buffer = this.ctx.createBuffer(1, samples.length, this.rate);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    if (this.at < now) this.at = now + 0.04;
    this.itemStart ??= this.at;
    const wasIdle = this.sources.size === 0;
    source.start(this.at);
    this.at += buffer.duration;
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      if (this.sources.size === 0) this.onPlaying(false);
    };
    if (wasIdle) this.onPlaying(true);
  }

  /** Milliseconds of the current answer heard so far. */
  heardMs(): number {
    return this.itemStart === null
      ? 0
      : Math.max(0, Math.round((Math.min(this.ctx.currentTime, this.at) - this.itemStart) * 1000));
  }

  /** Stops at once (talked over): what was queued isn't played. */
  stop() {
    const had = this.sources.size > 0;
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        // Not started yet.
      }
    }
    this.sources.clear();
    this.at = 0;
    if (had) this.onPlaying(false);
  }

  close() {
    this.stop();
    document.removeEventListener("pointerdown", this.resume);
    void this.ctx.close().catch(() => {});
  }
}
