// Copies Excalidraw's fonts (the whiteboard under Teach → Whiteboard) from node_modules to
// public/excalidraw/, so the site serves them itself: without them Excalidraw falls back to a CDN.
// The page points window.EXCALIDRAW_ASSET_PATH there.
import { cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const from = join(dirname(require.resolve("@excalidraw/excalidraw")), "fonts");
const to = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "excalidraw", "fonts");
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
