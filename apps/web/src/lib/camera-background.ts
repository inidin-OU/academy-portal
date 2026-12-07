// The camera picture with another background: blurred, a preset or one's own picture.
import type { ImageSegmenter } from "@mediapipe/tasks-vision";
import { playing, steadyTicker } from "./studio-recorder";
import { readChoice, readJsonChoice, writeChoice, writeJsonChoice } from "./device-storage";

/**
 * A background behind the person on camera: the room as it is, blurred, a ready-made picture or
 * one's own picture. The person is found in the browser (MediaPipe selfie segmentation, served
 * from this site); the camera picture never leaves the computer for it.
 */
export type CameraBackground =
  | { kind: "none" }
  | { kind: "blur"; strength: "light" | "strong" }
  | { kind: "preset"; id: BackgroundPreset }
  | { kind: "image"; dataUrl: string };

/** The ready-made backgrounds, by id. */
export const backgroundPresets = ["studio", "brand", "warm", "dark"] as const;
/** One ready-made background's id. */
export type BackgroundPreset = (typeof backgroundPresets)[number];

/** CSS for the small tiles in the picker; drawPreset paints the same at full size. */
export const presetSwatch: Record<BackgroundPreset, string> = {
  studio: "radial-gradient(circle at 50% 40%, #f8fafc, #cbd5e1)",
  brand: "linear-gradient(135deg, #1e3a8a, #0d9488)",
  warm: "linear-gradient(135deg, #fde68a, #f59e0b 60%, #b45309)",
  dark: "radial-gradient(circle at 70% 30%, #134e4a, #0f172a 70%)",
};

/** Thrown when the person finder cannot be loaded in this browser. */
export class BackgroundUnavailableError extends Error {}

const STORAGE_KEY = "academy.studio.background";

/** The background chosen last: for this session, on this device only when asked (lib/device-storage.ts, ADR 0314). */
export function loadBackground(): CameraBackground {
  const stored = readJsonChoice<CameraBackground>(STORAGE_KEY);
  if (stored && ["none", "blur", "preset", "image"].includes(stored.kind)) return stored;
  return { kind: "none" };
}

/** A picture too large for the browser's storage is simply not remembered. */
export function saveBackground(bg: CameraBackground): void {
  writeJsonChoice(STORAGE_KEY, bg);
}

const IMAGE_KEY = "academy.studio.backgroundImage";

/** One's own picture from last time, to pick it again without looking for the file (same keeping as the background). */
export function loadCustomImage(): string | null {
  return readChoice(IMAGE_KEY);
}

/** Remembers one's own picture, kept like the background. */
export function saveCustomImage(dataUrl: string): void {
  writeChoice(IMAGE_KEY, dataUrl);
}

/** One's own picture, scaled to at most 1920 px wide, as a JPEG data URL (kept in this browser only). */
export async function pictureFromFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1920 / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

function drawPreset(ctx: CanvasRenderingContext2D, id: BackgroundPreset, w: number, h: number) {
  const radial = (x: number, y: number, r: number, stops: [number, string][]) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, c] of stops) g.addColorStop(at, c);
    return g;
  };
  const linear = (stops: [number, string][]) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    for (const [at, c] of stops) g.addColorStop(at, c);
    return g;
  };
  ctx.fillStyle =
    id === "studio"
      ? radial(w / 2, h * 0.4, Math.max(w, h) * 0.75, [
          [0, "#f8fafc"],
          [1, "#cbd5e1"],
        ])
      : id === "brand"
        ? linear([
            [0, "#1e3a8a"],
            [1, "#0d9488"],
          ])
        : id === "warm"
          ? linear([
              [0, "#fde68a"],
              [0.6, "#f59e0b"],
              [1, "#b45309"],
            ])
          : radial(w * 0.7, h * 0.3, Math.max(w, h) * 0.8, [
              [0, "#134e4a"],
              [0.7, "#0f172a"],
              [1, "#0f172a"],
            ]);
  ctx.fillRect(0, 0, w, h);
  // Soft out-of-focus lights, as in a room behind the speaker.
  if (id !== "studio") {
    const lights = id === "dark" ? "rgba(45,212,191,0.10)" : "rgba(255,255,255,0.12)";
    for (const [x, y, r] of [
      [0.15, 0.25, 0.12],
      [0.82, 0.7, 0.16],
      [0.6, 0.15, 0.08],
      [0.3, 0.8, 0.1],
    ] as const) {
      ctx.fillStyle = radial(x * w, y * h, r * w, [
        [0, lights],
        [1, "rgba(255,255,255,0)"],
      ]);
      ctx.fillRect(0, 0, w, h);
    }
  }
}

let segmenter: Promise<ImageSegmenter> | null = null;

/** The person finder, loaded once (about 13 MB of WebAssembly and a 250 kB model, both from this site). */
function loadSegmenter(): Promise<ImageSegmenter> {
  segmenter ??= import("@mediapipe/tasks-vision")
    .then(async ({ ImageSegmenter }) => {
      const create = (delegate: "GPU" | "CPU") =>
        ImageSegmenter.createFromOptions(
          {
            wasmLoaderPath: "/mediapipe/vision_wasm_internal.js",
            wasmBinaryPath: "/mediapipe/vision_wasm_internal.wasm",
          },
          {
            baseOptions: { modelAssetPath: "/mediapipe/selfie_segmenter.tflite", delegate },
            runningMode: "VIDEO",
            outputConfidenceMasks: true,
            outputCategoryMask: false,
          },
        );
      // The graphics card where the browser allows it, else the processor.
      try {
        return await create("GPU");
      } catch {
        return create("CPU");
      }
    })
    .catch((err: unknown) => {
      segmenter = null;
      throw new BackgroundUnavailableError(err instanceof Error ? err.message : String(err));
    });
  return segmenter;
}

/** The new background, painted once at the camera's size (cover-fit for pictures); null for none and blurring. */
async function backdropFor(bg: CameraBackground, w: number, h: number): Promise<HTMLCanvasElement | null> {
  if (bg.kind !== "preset" && bg.kind !== "image") return null;
  const backdrop = document.createElement("canvas");
  backdrop.width = w;
  backdrop.height = h;
  const bctx = backdrop.getContext("2d")!;
  if (bg.kind === "preset") drawPreset(bctx, bg.id, w, h);
  else {
    const img = new Image();
    img.src = bg.dataUrl;
    await img.decode();
    const fit = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * fit;
    const dh = img.naturalHeight * fit;
    bctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }
  return backdrop;
}

/** Width of the picture the person is looked for in; the mask is scaled up with soft edges. */
const MASK_WIDTH = 256;

/**
 * The camera with its background replaced or blurred, as a new stream (the camera itself stays
 * open; `stop` ends only the effect). `none` returns the camera unchanged.
 *
 * The picture is drawn 30 times a second; finding the person costs more, so it runs only as often
 * as the computer manages at about half its time, and in between the last outline is used. A slow
 * computer gets a slightly lagging outline instead of a stuttering video or a frozen page.
 */
export async function withBackground(
  camera: MediaStream,
  bg: CameraBackground,
): Promise<{ stream: MediaStream; stop: () => void }> {
  if (bg.kind === "none") return { stream: camera, stop: () => {} };
  const seg = await loadSegmenter();
  const video = await playing(camera);
  const settings = camera.getVideoTracks()[0]?.getSettings() ?? {};
  const w = video.videoWidth || settings.width || 1280;
  const h = video.videoHeight || settings.height || 720;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const small = document.createElement("canvas");
  small.width = MASK_WIDTH;
  small.height = Math.max(1, Math.round((MASK_WIDTH * h) / w));
  const sctx = small.getContext("2d")!;
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = small.width;
  maskCanvas.height = small.height;
  const mctx = maskCanvas.getContext("2d")!;
  const mask = mctx.createImageData(small.width, small.height);
  // The mask with softened edges, still small: scaling it up smooths it further at no cost.
  const soft = document.createElement("canvas");
  soft.width = small.width;
  soft.height = small.height;
  const softCtx = soft.getContext("2d")!;
  const person = document.createElement("canvas");
  person.width = w;
  person.height = h;
  const pctx = person.getContext("2d")!;

  const backdrop = await backdropFor(bg, w, h);
  // Blurring is done at a quarter of the size (16 times fewer pixels) and scaled up.
  const blurred = document.createElement("canvas");
  blurred.width = Math.max(1, Math.round(w / 4));
  blurred.height = Math.max(1, Math.round(h / 4));
  const blurCtx = blurred.getContext("2d")!;
  const blurPx = bg.kind === "blur" ? (bg.strength === "strong" ? 6 : 2.5) * (blurred.width / 320) : 0;

  let last = 0;
  let hasMask = false;
  /** When the person may be looked for again: after a pause as long as the last search took. */
  let nextSearch = 0;

  const findPerson = () => {
    const began = performance.now();
    sctx.drawImage(video, 0, 0, small.width, small.height);
    // Timestamps must grow, also when two searches come within the same millisecond.
    last = Math.max(last + 1, began);
    const result = seg.segmentForVideo(small, last);
    const confidence = result.confidenceMasks?.[0]?.getAsFloat32Array();
    if (confidence) {
      for (let i = 0; i < confidence.length; i++) mask.data[i * 4 + 3] = Math.round(confidence[i]! * 255);
      mctx.putImageData(mask, 0, 0);
      softCtx.clearRect(0, 0, soft.width, soft.height);
      softCtx.filter = "blur(1px)";
      softCtx.drawImage(maskCanvas, 0, 0);
      softCtx.filter = "none";
      hasMask = true;
    }
    result.close();
    const ended = performance.now();
    nextSearch = ended + (ended - began);
  };

  const draw = () => {
    if (!video.videoWidth || video.readyState < 2) return;
    if (performance.now() >= nextSearch) findPerson();

    if (backdrop) ctx.drawImage(backdrop, 0, 0);
    else {
      const m = Math.ceil(blurPx * 2);
      blurCtx.filter = `blur(${blurPx}px)`;
      // Drawn a little larger, so the blur doesn't darken the edges.
      blurCtx.drawImage(video, -m, -m, blurred.width + 2 * m, blurred.height + 2 * m);
      blurCtx.filter = "none";
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(blurred, 0, 0, w, h);
    }
    if (!hasMask) return;
    // The person: the soft mask scaled up, filled with the camera picture.
    pctx.globalCompositeOperation = "copy";
    pctx.imageSmoothingQuality = "high";
    pctx.drawImage(soft, 0, 0, w, h);
    pctx.globalCompositeOperation = "source-in";
    pctx.drawImage(video, 0, 0, w, h);
    pctx.globalCompositeOperation = "source-over";
    ctx.drawImage(person, 0, 0);
  };
  draw();
  // Not requestAnimationFrame: the effect must go on while another tab is in front.
  const stopTicker = steadyTicker(draw, 1000 / 30);
  const stream = canvas.captureStream(30);
  return {
    stream,
    stop: () => {
      stopTicker();
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
  };
}
