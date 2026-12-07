// Copies MediaPipe's WebAssembly (the person finder behind camera backgrounds in the Studio) from
// node_modules to public/, so the site serves it itself instead of loading it from a CDN.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const to = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "mediapipe");
mkdirSync(to, { recursive: true });
for (const file of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"])
  copyFileSync(require.resolve(`@mediapipe/tasks-vision/${file}`), join(to, file));
