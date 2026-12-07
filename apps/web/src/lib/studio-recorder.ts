/**
 * Recording in the Studio: camera, sound only, the screen, or the screen with the camera in a
 * circle in the corner (drawn together on a canvas). Sound from the microphone and from a shared
 * screen or tab is mixed. MediaRecorder encodes in whatever the browser supports (WebM in
 * Chromium and Firefox, MP4 in Safari); the file then goes through the normal media pipeline.
 */

import type { CameraBackground } from "./camera-background";

/** What a recording takes: the camera, sound only, the screen, or the screen with the camera in a corner. */
export type RecordingMode = "camera" | "audio" | "screen" | "screenCamera";
/** The recording modes, in the order they are offered. */
export const recordingModes: RecordingMode[] = ["camera", "audio", "screen", "screenCamera"];

/** Phones and tablets can't capture the screen from a browser (no getDisplayMedia). */
export const canRecordScreen = () =>
  typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
/** Whether the browser can record at all (MediaRecorder and a camera or microphone). */
export const canRecord = () =>
  typeof MediaRecorder !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";

/** Things to point at while recording the screen. A tool draws one mark, then the page is usable again. */
export const markTools = ["rect", "arrow", "pen", "text"] as const;
/** One of the marking tools. */
export type MarkTool = (typeof markTools)[number];
/** The colours marks can be drawn in. */
export const markColors = ["#ef4444", "#f59e0b", "#14b8a6", "#3b82f6"] as const;

/**
 * Calls `fn` every `ms` milliseconds, driven by a worker: timers on a page in a background tab are
 * slowed to about once a second, which would make a composed screen + camera video stutter while
 * people work in another tab. Returns a function that stops it.
 */
export function steadyTicker(fn: () => void, ms: number): () => void {
  try {
    const url = URL.createObjectURL(
      new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: "text/javascript" }),
    );
    const worker = new Worker(url);
    worker.onmessage = fn;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}

/** What kind of surface a screen share is: a browser tab, a window or a whole monitor. */
export type SurfaceKind = "browser" | "window" | "monitor";

/**
 * Lets the person pick one thing to record in the browser's own dialog: a tab, a window or a whole
 * screen (call from a click). Sharing this tab cuts the picture to `cropTo` (the page without the
 * recorder's side panel).
 */
export async function pickScreen(cropTo?: Element | null): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    // Native resolution up to 4K, so recordings stay sharp on large screens.
    video: { frameRate: { ideal: 30 }, width: { max: 3840 }, height: { max: 2160 } },
    audio: true,
    // Chromium: every kind of surface on offer, this tab included, system sound where possible.
    ...({
      selfBrowserSurface: "include",
      surfaceSwitching: "include",
      systemAudio: "include",
      monitorTypeSurfaces: "include",
    } as object),
  });
  await cropToElement(stream.getVideoTracks()[0], cropTo);
  return stream;
}

/** What a picked source is, for the list of sources and for compact controls during screen recordings. */
export function surfaceOf(stream: MediaStream): { kind: SurfaceKind | null; label: string } {
  const track = stream.getVideoTracks()[0];
  const kind = (track?.getSettings() as { displaySurface?: string } | undefined)?.displaySurface;
  return {
    kind: kind === "browser" || kind === "window" || kind === "monitor" ? kind : null,
    label: track?.label ?? "",
  };
}

/**
 * Draws the screens side by side (scaled to one height, at most 2160 px high and 7680 px wide) and
 * the camera in a circle in the corner, 30 times a second, into one picture. Every screen
 * recording goes through here, even of one source: browsers only deliver a new screen picture
 * when something on it changes, so a still screen would end the video after a few seconds; the
 * canvas gives a steady 30 frames per second.
 */
async function compose(
  screens: MediaStream[],
  camera: MediaStream | null,
): Promise<{ picture: MediaStream; stop: () => void }> {
  const videos = await Promise.all(screens.map(playing));
  const cameraVideo = camera ? await playing(camera) : null;
  const sizes = screens.map((x) => x.getVideoTracks()[0]!.getSettings());
  const height = Math.min(2160, Math.max(...sizes.map((z) => z.height ?? 1080)));
  const widths = sizes.map((z) => ((z.width ?? 1920) * height) / (z.height ?? 1080));
  const total = widths.reduce((a, b) => a + b, 0) || 1920;
  const scale = Math.min(1, 7680 / total);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((total * scale) / 2) * 2;
  canvas.height = Math.round((height * scale) / 2) * 2;
  const ctx = canvas.getContext("2d")!;
  const draw = () => {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let x = 0;
    videos.forEach((v, i) => {
      const w = widths[i]! * scale;
      // A source that was stopped leaves its place dark; the others go on.
      if (
        v.srcObject instanceof MediaStream &&
        v.srcObject.getVideoTracks()[0]?.readyState === "live" &&
        v.videoWidth
      ) {
        const fit = Math.min(w / v.videoWidth, canvas.height / v.videoHeight);
        const dw = v.videoWidth * fit;
        const dh = v.videoHeight * fit;
        ctx.drawImage(v, x + (w - dw) / 2, (canvas.height - dh) / 2, dw, dh);
      }
      x += w;
    });
    if (!cameraVideo) return;
    const r = Math.round(canvas.height * 0.13);
    const cx = canvas.width - r - Math.round(canvas.height * 0.04);
    const cy = canvas.height - r - Math.round(canvas.height * 0.04);
    const side = Math.min(cameraVideo.videoWidth, cameraVideo.videoHeight);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    if (side)
      ctx.drawImage(
        cameraVideo,
        (cameraVideo.videoWidth - side) / 2,
        (cameraVideo.videoHeight - side) / 2,
        side,
        side,
        cx - r,
        cy - r,
        r * 2,
        r * 2,
      );
    ctx.restore();
    ctx.lineWidth = Math.max(3, r * 0.05);
    ctx.strokeStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  };
  // Not requestAnimationFrame: recording must go on while another tab is in front.
  const stop = steadyTicker(draw, 1000 / 30);
  return { picture: canvas.captureStream(30), stop };
}

/** Cuts a capture of this tab to an element's box; ignored where unsupported or when another surface is shared. */
async function cropToElement(track: MediaStreamTrack | undefined, element: Element | null | undefined): Promise<void> {
  const CropTarget = (globalThis as { CropTarget?: { fromElement(e: Element): Promise<unknown> } }).CropTarget;
  const croppable = track as (MediaStreamTrack & { cropTo?: (target: unknown) => Promise<void> }) | undefined;
  if (!element || !CropTarget || !croppable?.cropTo) return;
  try {
    await croppable.cropTo(await CropTarget.fromElement(element));
  } catch {
    // Another tab, a window or the whole screen: recorded as it is.
  }
}

/**
 * Video bitrate for a picture's size: about 0.09 bits per pixel and frame at 30 fps, so a full HD
 * screen gets ~5.6 Mbit/s and 4K ~22 Mbit/s (text on screen stays crisp), at least 2.5 Mbit/s.
 */
function bitrateFor(track: MediaStreamTrack | undefined): number {
  const s = track?.getSettings();
  const pixels = (s?.width ?? 1280) * (s?.height ?? 720);
  return Math.round(Math.min(25_000_000, Math.max(2_500_000, pixels * 30 * 0.09)));
}

/** Whether the mixer runs (or starts within a moment); it can't without a click on its page. */
async function running(audio: AudioContext): Promise<boolean> {
  if (audio.state === "running") return true;
  await Promise.race([audio.resume(), new Promise((r) => setTimeout(r, 300))]);
  return (audio.state as AudioContextState) === "running";
}

const VIDEO_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4;codecs=avc1,mp4a",
  "video/mp4",
];
const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

const pickType = (types: string[]) => types.find((t) => MediaRecorder.isTypeSupported(t));

/** What a recorder is made of: its streams, the mixer and its nodes, the preview and how to end its drawing. */
interface RecorderParts {
  mode: RecordingMode;
  output: MediaStream;
  inputs: MediaStream[];
  audio: AudioContext;
  /** Nodes this recording added to a shared mixer, taken out again on close. */
  nodes: AudioNode[];
  ownsAudio: boolean;
  preview: MediaStream | null;
  /** Ends the drawing loops (screen composition, camera background). */
  stopDrawing?: () => void;
}

/** The microphone, when it is wanted or the mode records sound only; null without one. */
async function micFor(mode: RecordingMode, wanted: boolean): Promise<MediaStream | null> {
  return wanted || mode === "audio"
    ? await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    : null;
}

/** The camera, as large as the mode shows it (full picture, or the corner circle over a screen); null without one. */
async function cameraFor(mode: RecordingMode): Promise<MediaStream | null> {
  return mode === "camera" || mode === "screenCamera"
    ? await navigator.mediaDevices.getUserMedia({
        video: mode === "camera" ? { width: 1280, height: 720 } : { width: 640, height: 480 },
      })
    : null;
}

/**
 * One sound track: the microphone and whatever the shared tabs, windows or screens play. Several are mixed in
 * `audio`; the mixer's nodes are added to `nodes`.
 */
async function soundOf(
  audio: AudioContext,
  nodes: AudioNode[],
  mic: MediaStream | null,
  screens: MediaStream[],
): Promise<MediaStreamTrack[]> {
  const sound = [...(mic?.getAudioTracks() ?? []), ...screens.flatMap((x) => x.getAudioTracks())];
  let soundTracks: MediaStreamTrack[] = [];
  if (sound.length === 1) soundTracks = sound;
  else if (sound.length > 1) {
    if (await running(audio)) {
      const mix = audio.createMediaStreamDestination();
      nodes.push(mix);
      for (const track of sound) {
        const source = audio.createMediaStreamSource(new MediaStream([track]));
        source.connect(mix);
        nodes.push(source);
      }
      soundTracks = mix.stream.getAudioTracks();
    } else {
      // A mixer that doesn't run would record silence that stops the video after a moment:
      // keep the microphone (or the first sound) instead.
      soundTracks = [mic?.getAudioTracks()[0] ?? sound[0]!];
    }
  }
  return soundTracks;
}

/** A muted, inline video element playing the stream, once it plays. */
export function playing(stream: MediaStream): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  return video.play().then(() => video);
}

/** One Studio recording: its streams, mixer and MediaRecorder, from open() to close(). */
export class StudioRecorder {
  /** What to show while recording (the camera, the screen, or the composed picture); null for sound only. */
  readonly preview: MediaStream | null;
  /** Called when the person stops sharing their screen from the browser's own controls. */
  onSourceEnded: (() => void) | null = null;

  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private analyser: AnalyserNode | null = null;
  private levels: Uint8Array<ArrayBuffer> | null = null;
  private stopTicker: (() => void) | undefined;
  readonly mode: RecordingMode;
  private readonly output: MediaStream;
  private readonly inputs: MediaStream[];
  private readonly audio: AudioContext;
  /** Nodes this recording added to a shared mixer, taken out again on close. */
  private readonly nodes: AudioNode[];
  private readonly ownsAudio: boolean;

  private constructor({ mode, output, inputs, audio, nodes, ownsAudio, preview, stopDrawing }: RecorderParts) {
    this.mode = mode;
    this.output = output;
    this.inputs = inputs;
    this.audio = audio;
    this.nodes = nodes;
    this.ownsAudio = ownsAudio;
    this.preview = preview;
    this.stopTicker = stopDrawing;
    const sound = output.getAudioTracks();
    if (sound.length) {
      this.analyser = audio.createAnalyser();
      this.analyser.fftSize = 512;
      audio.createMediaStreamSource(new MediaStream(sound)).connect(this.analyser);
      this.levels = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    }
    // The recording ends on its own once every shared source (or the camera) has been stopped.
    const pictures = inputs.flatMap((x) => x.getVideoTracks());
    for (const track of pictures)
      track.addEventListener("ended", () => pictures.every((t) => t.readyState === "ended") && this.onSourceEnded?.());
  }

  /**
   * Prepares a recording (not started yet): asks for the microphone and camera as the mode needs.
   * `screens`: what was picked with pickScreen (tabs, windows, whole screens); several are placed
   * side by side in one picture, e.g. two monitors.
   */
  static async open(
    mode: RecordingMode,
    opts: { mic: boolean; screens?: MediaStream[]; audio?: AudioContext; background?: CameraBackground },
  ): Promise<StudioRecorder> {
    const screens = mode === "screen" || mode === "screenCamera" ? (opts.screens ?? []) : [];
    if ((mode === "screen" || mode === "screenCamera") && !screens.length) throw new Error("no screen picked");
    const inputs: MediaStream[] = [...screens];
    // The mixer only runs once the page that made it has been clicked (browser autoplay rules), so
    // the caller passes one started from a click in this tab; the controls window is another page.
    const audio = opts.audio ?? new AudioContext();
    const ownsAudio = !opts.audio;
    const nodes: AudioNode[] = [];
    let stopBackground = () => {};
    try {
      const mic = await micFor(mode, opts.mic);
      if (mic) inputs.push(mic);
      const camera = await cameraFor(mode);
      if (camera) inputs.push(camera);
      // The person in front of a blurred or replaced background; loaded only when chosen.
      let picture = camera;
      if (camera && opts.background && opts.background.kind !== "none") {
        const { withBackground } = await import("./camera-background");
        const effect = await withBackground(camera, opts.background);
        picture = effect.stream;
        stopBackground = effect.stop;
      }

      const soundTracks = await soundOf(audio, nodes, mic, screens);

      if (screens.length > 0) {
        const composed = await compose(screens, picture);
        const output = new MediaStream([...composed.picture.getVideoTracks(), ...soundTracks]);
        const stopAll = () => {
          composed.stop();
          stopBackground();
        };
        return new StudioRecorder({
          mode,
          output,
          inputs,
          audio,
          nodes,
          ownsAudio,
          preview: composed.picture,
          stopDrawing: stopAll,
        });
      }

      const pictureTracks = picture?.getVideoTracks() ?? [];
      const output = new MediaStream([...pictureTracks, ...soundTracks]);
      return new StudioRecorder({
        mode,
        output,
        inputs,
        audio,
        nodes,
        ownsAudio,
        preview: pictureTracks.length ? new MediaStream(pictureTracks) : null,
        stopDrawing: stopBackground,
      });
    } catch (err) {
      stopBackground();
      for (const x of inputs) x.getTracks().forEach((t) => t.stop());
      if (ownsAudio) void audio.close();
      throw err;
    }
  }

  get state(): RecordingState | "idle" {
    return this.recorder?.state ?? "idle";
  }

  /** Loudness of the sound right now, 0 to 1 (for a level meter). */
  level(): number {
    if (!this.analyser || !this.levels) return 0;
    this.analyser.getByteTimeDomainData(this.levels);
    let peak = 0;
    for (const v of this.levels) peak = Math.max(peak, Math.abs(v - 128));
    return Math.min(1, peak / 100);
  }

  start(): void {
    void this.audio.resume();
    const soundOnly = this.output.getVideoTracks().length === 0;
    const mimeType = pickType(soundOnly ? AUDIO_TYPES : VIDEO_TYPES);
    this.recorder = new MediaRecorder(this.output, {
      ...(mimeType ? { mimeType } : {}),
      ...(soundOnly
        ? { audioBitsPerSecond: 128_000 }
        : { videoBitsPerSecond: bitrateFor(this.output.getVideoTracks()[0]), audioBitsPerSecond: 160_000 }),
    });
    this.chunks = [];
    this.recorder.ondataavailable = (e) => e.data.size > 0 && this.chunks.push(e.data);
    this.recorder.start(1000);
  }

  pause(): void {
    if (this.recorder?.state === "recording") this.recorder.pause();
  }

  resume(): void {
    if (this.recorder?.state === "paused") this.recorder.resume();
  }

  /** Ends the recording and returns the file. Camera, microphone and screen stay open until close(). */
  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      const rec = this.recorder;
      const done = () => resolve(new Blob(this.chunks, { type: (rec?.mimeType || "video/webm").split(";")[0] }));
      if (!rec || rec.state === "inactive") return done();
      rec.onstop = done;
      rec.stop();
    });
  }

  /** Releases camera, microphone and screen. */
  close(): void {
    this.stopTicker?.();
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
    for (const s of [...this.inputs, this.output]) s.getTracks().forEach((t) => t.stop());
    for (const node of this.nodes) node.disconnect();
    this.analyser?.disconnect();
    if (this.ownsAudio) void this.audio.close();
  }
}
