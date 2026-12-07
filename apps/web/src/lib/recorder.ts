// Recording a live room's stage in the host's browser, with only the people who agreed to it.
/**
 * Who the recording may take in right now (ADR 0309): the people who agreed (from the server), and
 * whose content is on the stage. Everything of everyone else stays out: picture, name and sound.
 */
export interface RecordingAllowance {
  users: ReadonlySet<string>;
  /** Who presents what fills the stage (a shared screen, slides, a board); null: nothing. */
  contentOwner: string | null;
}

/**
 * Records the stage in the host's browser: the video tiles of the people who agreed are drawn
 * onto a canvas grid and their audio tracks mixed, then MediaRecorder encodes WebM. A tile
 * carries its person in `data-user`; one without, or of someone who didn't agree, is left out.
 * The file is uploaded when the session ends and enters the video pipeline.
 * (With an SFU, server-side composite egress replaces this.)
 */
export class StageRecorder {
  private readonly canvas = document.createElement("canvas");
  private readonly audio = new AudioContext();
  private readonly mix = this.audio.createMediaStreamDestination();
  private readonly sources = new Map<MediaStream, MediaStreamAudioSourceNode>();
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly tiles: () => (HTMLVideoElement | HTMLCanvasElement)[],
    private readonly allowance: () => RecordingAllowance,
  ) {
    this.canvas.width = 1280;
    this.canvas.height = 720;
  }

  start(): void {
    void this.audio.resume();
    const ctx = this.canvas.getContext("2d")!;
    // A timer rather than requestAnimationFrame: recording must continue in a background tab.
    this.timer = setInterval(() => this.draw(ctx), 1000 / 25);
    const stream = new MediaStream([
      ...this.canvas.captureStream(25).getVideoTracks(),
      ...this.mix.stream.getAudioTracks(),
    ]);
    const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    this.recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
    this.chunks = [];
    this.recorder.ondataavailable = (e) => e.data.size > 0 && this.chunks.push(e.data);
    this.recorder.start(1000);
  }

  get recording(): boolean {
    return this.recorder?.state === "recording";
  }

  /** Started and not finished yet (it may be paused). */
  get active(): boolean {
    return !!this.recorder && this.recorder.state !== "inactive";
  }

  /** Holds the recording; `resume` continues the same file. */
  pause(): void {
    if (this.recorder?.state === "recording") this.recorder.pause();
  }

  resume(): void {
    if (this.recorder?.state === "paused") this.recorder.resume();
  }

  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      const rec = this.recorder;
      if (!rec || rec.state === "inactive") return resolve(new Blob(this.chunks, { type: "video/webm" }));
      rec.onstop = () => {
        clearInterval(this.timer);
        void this.audio.close();
        resolve(new Blob(this.chunks, { type: rec.mimeType.split(";")[0] || "video/webm" }));
      };
      rec.stop();
    });
  }

  /**
   * Mirrors the stage: what is presented fills the picture with the presenter's camera in a
   * circle in the corner; otherwise the cameras on stage side by side. The sound of the people
   * who agreed is mixed in, the audience's too, but only the stage is drawn. Content counts as its
   * presenter's: it is left out while they aren't recorded.
   */
  private draw(ctx: CanvasRenderingContext2D): void {
    const { users, contentOwner } = this.allowance();
    const recorded = (v: HTMLVideoElement | HTMLCanvasElement) =>
      v.dataset.stage === "content"
        ? contentOwner !== null && users.has(contentOwner)
        : !!v.dataset.user && users.has(v.dataset.user);
    const all = this.tiles().filter(recorded);
    this.syncAudio(
      all.flatMap((v) => (v instanceof HTMLVideoElement && v.srcObject instanceof MediaStream ? [v.srcObject] : [])),
    );
    const { width: W, height: H } = this.canvas;
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, H);
    const shown = all.filter((v) => size(v).w && v.dataset.stage !== "audience");
    const content = shown.find((v) => v.dataset.stage === "content");
    if (content) {
      this.fit(ctx, content, [0, 0, W, H]);
      const pip = shown.find((v) => v.dataset.stage === "pip");
      if (pip) {
        const r = H * 0.14;
        const cx = W - r - 24;
        const cy = H - r - 24;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();
        // Cover the circle with the middle of the camera picture.
        const { w: pw, h: ph } = size(pip);
        const scale = Math.max((2 * r) / pw, (2 * r) / ph);
        ctx.drawImage(pip, cx - (pw * scale) / 2, cy - (ph * scale) / 2, pw * scale, ph * scale);
        ctx.restore();
      }
      return;
    }
    // Content that can't be drawn (a canvas deck, a text): the presenter's camera instead.
    const tiles = shown;
    if (tiles.length === 0) return;
    const cols = Math.ceil(Math.sqrt(tiles.length));
    const rows = Math.ceil(tiles.length / cols);
    const w = W / cols;
    const h = H / rows;
    tiles.forEach((v, i) => {
      const x = (i % cols) * w;
      const y = Math.floor(i / cols) * h;
      this.fit(ctx, v, [x, y, w, h]);
      const name = v.dataset.name;
      if (name) {
        ctx.fillStyle = "rgba(15,23,42,0.7)";
        ctx.fillRect(x + 8, y + h - 34, ctx.measureText(name).width + 16, 26);
        ctx.fillStyle = "#fff";
        ctx.font = "16px system-ui, sans-serif";
        ctx.fillText(name, x + 16, y + h - 15);
      }
    });
  }

  /** Letterboxes a picture into a box, keeping its aspect ratio. */
  private fit(
    ctx: CanvasRenderingContext2D,
    v: HTMLVideoElement | HTMLCanvasElement,
    [x, y, w, h]: readonly [x: number, y: number, w: number, h: number],
  ): void {
    const { w: vw, h: vh } = size(v);
    const scale = Math.min(w / vw, h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    ctx.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  private syncAudio(streams: MediaStream[]): void {
    for (const s of streams) {
      if (this.sources.has(s) || s.getAudioTracks().length === 0) continue;
      const node = this.audio.createMediaStreamSource(s);
      node.connect(this.mix);
      this.sources.set(s, node);
    }
    for (const [s, node] of this.sources) {
      if (!streams.includes(s)) {
        node.disconnect();
        this.sources.delete(s);
      }
    }
  }
}

const size = (v: HTMLVideoElement | HTMLCanvasElement) =>
  v instanceof HTMLVideoElement ? { w: v.videoWidth, h: v.videoHeight } : { w: v.width, h: v.height };
