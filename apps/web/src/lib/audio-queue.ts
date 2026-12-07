/** A few milliseconds faded in and out at each piece's edges: no click where pieces meet. */
const FADE_S = 0.012;

/**
 * The AI's voice in the conversation mode (ADR 0202): sentences arrive one by one (base64 audio) and
 * play one after the other; stopping drops what is left. They are decoded and scheduled back to back
 * on one audio clock, with a short fade at each edge, so the joins between pieces (more of them since
 * each language is read apart) make no sound of their own. Without Web Audio, each plays as an element.
 */
export class AudioQueue {
  private ctx: AudioContext | null = null;
  /** Pieces in order: each waits for the one before to be decoded and scheduled. */
  private chain: Promise<void> = Promise.resolve();
  /** Pieces pushed and not yet finished. */
  private pending = 0;
  private sources = new Set<AudioBufferSourceNode | HTMLAudioElement>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  /** When the last scheduled piece ends, on the audio clock. */
  private endsAt = 0;
  /** Raised by stop(): pieces of an earlier generation are dropped. */
  private generation = 0;
  private idleWaiters: (() => void)[] = [];

  constructor(private readonly onChange: (playing: boolean) => void = () => {}) {}

  /** Whether a sentence plays or waits. */
  get busy() {
    return this.pending > 0;
  }

  /** A piece of speech; `onStart` when it starts to sound (its text is shown then, ADR 0212). */
  push(contentType: string, base64: string, onStart?: () => void) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    this.pushBlob(new Blob([bytes], { type: contentType }), onStart);
  }

  pushBlob(blob: Blob, onStart?: () => void) {
    const gen = this.generation;
    if (this.pending++ === 0) this.onChange(true);
    this.chain = this.chain.then(() => (gen === this.generation ? this.schedule(blob, gen, onStart) : undefined));
  }

  /** Resolves once nothing plays or waits. */
  idle(): Promise<void> {
    return this.busy ? new Promise((r) => this.idleWaiters.push(r)) : Promise.resolve();
  }

  stop() {
    this.generation++;
    for (const s of this.sources) {
      try {
        if (s instanceof HTMLAudioElement) s.pause();
        else s.stop();
      } catch {
        // Already ended.
      }
    }
    this.sources.clear();
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.pending = 0;
    this.endsAt = 0;
    this.chain = Promise.resolve();
    this.settle();
  }

  /** Lets the audio clock go once the conversation ends. */
  close() {
    this.stop();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor =
      typeof window === "undefined"
        ? undefined
        : (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    this.ctx = Ctor ? new Ctor() : null;
    return this.ctx;
  }

  private async schedule(blob: Blob, gen: number, onStart?: () => void) {
    const ctx = this.context();
    let buffer: AudioBuffer | null = null;
    try {
      if (ctx) {
        if (ctx.state === "suspended") await ctx.resume();
        buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      }
    } catch {
      buffer = null;
    }
    if (gen !== this.generation) return;
    if (!ctx || !buffer) return this.playElement(blob, gen, onStart);
    const start = Math.max(ctx.currentTime + 0.03, this.endsAt);
    const fade = Math.min(FADE_S, buffer.duration / 4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(1, start + fade);
    gain.gain.setValueAtTime(1, start + buffer.duration - fade);
    gain.gain.linearRampToValueAtTime(0, start + buffer.duration);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain).connect(ctx.destination);
    source.onended = () => {
      this.sources.delete(source);
      if (gen === this.generation) this.finish();
    };
    this.sources.add(source);
    source.start(start);
    this.endsAt = start + buffer.duration;
    const timer = setTimeout(
      () => {
        this.timers.delete(timer);
        if (gen === this.generation) onStart?.();
      },
      Math.max(0, (start - ctx.currentTime) * 1000),
    );
    this.timers.add(timer);
  }

  /** Without Web Audio: the piece as an element, after the ones before it. */
  private playElement(blob: Blob, gen: number, onStart?: () => void): Promise<void> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      this.sources.add(audio);
      const done = () => {
        URL.revokeObjectURL(url);
        this.sources.delete(audio);
        if (gen === this.generation) this.finish();
        resolve();
      };
      audio.onended = done;
      audio.onerror = done;
      onStart?.();
      audio.play().catch(done);
    });
  }

  private finish() {
    this.pending = Math.max(0, this.pending - 1);
    this.settle();
  }

  private settle() {
    if (this.busy) return;
    this.onChange(false);
    const waiters = this.idleWaiters.splice(0);
    waiters.forEach((w) => w());
  }
}
