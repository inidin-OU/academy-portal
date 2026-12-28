import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { config, isEditorPath } from "./proxy";

/** The video editor loads everything from our host (ADR 0334, LR5; ADR 0336). */
const web = fileURLToPath(new URL("..", import.meta.url));
const patch = readFileSync(join(web, "editor/academy.patch"), "utf8");
const build = readFileSync(join(web, "scripts/build-editor.mjs"), "utf8");
const assets = JSON.parse(readFileSync(join(web, "editor/assets.json"), "utf8")) as {
  models: { file: string; url: string; mirrors?: string[]; sha256: string }[];
};
const added = patch
  .split("\n")
  .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
  .join("\n");

describe("the video editor's own files", () => {
  it("points every program file and model OpenReel loads from a CDN to /editor/vendor/ in the Academy", () => {
    for (const local of [
      "/editor/vendor/ffmpeg",
      "/editor/vendor/mediabunny.mjs",
      "mediapipe/vision_bundle.cjs",
      "mediapipe/wasm",
      "models/selfie_multiclass_256x256.tflite",
      "models/selfie_segmenter.tflite",
      "models/face_landmarker.task",
      "/editor/vendor/models/silero_vad.onnx",
      "/editor/vendor/transformers/",
      "/editor/vendor/models/",
      "/editor/fonts/helvetiker_bold.typeface.json",
      "/fonts/google-fonts.css",
    ])
      expect(added, local).toContain(local);
    // Outside services are off: AI providers, KieAI, OpenReel's cloud, its stabilisation build.
    expect(added).toContain("Outside AI services are turned off in the Academy");
    expect(added).toContain("KieAI is turned off in the Academy");
    expect(added).toContain("Stabilisation isn't available in the Academy");
    expect(added).toContain("Sharing through the OpenReel cloud is turned off in the Academy");
    // The Google fonts stylesheet goes.
    expect(patch).toMatch(/^-.*fonts\.googleapis\.com/m);
  });

  it("copies the program files and checks every model it fetches at build time", () => {
    for (const copied of [
      "vendor/mediabunny.mjs",
      "vendor/ffmpeg",
      "vendor/mediapipe",
      "vendor/transformers",
      "vendor/models",
    ])
      expect(build, copied).toContain(copied);
    expect(build).toContain("SHA-256");
    for (const m of assets.models) {
      expect(m.sha256, m.file).toMatch(/^[0-9a-f]{64}$/);
      // Pinned versions only: a "latest" address could change under the checksum.
      for (const url of [m.url, ...(m.mirrors ?? [])]) {
        expect(url, m.file).not.toContain("latest");
        expect(url, m.file).not.toContain("/resolve/main/");
        expect(url, m.file).toMatch(/^https:\/\//);
      }
      expect(added, m.file).toContain(m.file);
    }
  });

  it("gives the editor's page and its workers their own policy", () => {
    expect(config.matcher).toContain("/editor");
    expect(config.matcher).toContain("/editor/:path*");
    expect(isEditorPath("/editor")).toBe(true);
    expect(isEditorPath("/editor/assets/person-segmentation-worker.js")).toBe(true);
    expect(isEditorPath("/editorial")).toBe(false);
  });

  // After a build (scripts/build-editor.mjs): the page and its vendored files are there.
  const out = join(web, "public/editor");
  it.skipIf(!existsSync(join(out, ".build-id")))("is built with every file it loads at hand", () => {
    const index = readFileSync(join(out, "index.html"), "utf8");
    expect(index).not.toMatch(/https?:\/\//);
    for (const m of [...assets.models.map((x) => x.file), "selfie_segmenter.tflite"])
      expect(existsSync(join(out, "vendor/models", m)), m).toBe(true);
    expect(existsSync(join(out, "vendor/mediapipe/vision_bundle.cjs"))).toBe(true);
    expect(readdirSync(join(out, "vendor/mediapipe/wasm")).some((f) => f.endsWith(".wasm"))).toBe(true);
    expect(readdirSync(join(out, "vendor/transformers")).some((f) => f.endsWith(".wasm"))).toBe(true);
    expect(existsSync(join(out, "vendor/ffmpeg/ffmpeg-core.wasm"))).toBe(true);
    expect(existsSync(join(out, "fonts/google-fonts.css"))).toBe(true);
    expect(readFileSync(join(out, "fonts/google-fonts.css"), "utf8")).not.toMatch(/https?:\/\//);
  });
});
