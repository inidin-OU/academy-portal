// Copies Mermaid's browser bundle (Creative Space diagrams) from node_modules to public/mermaid/,
// so the site serves it itself. public/mermaid/render.html loads it inside a sandboxed iframe.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const from = join(dirname(require.resolve("mermaid/package.json")), "dist", "mermaid.min.js");
const to = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "mermaid");
mkdirSync(to, { recursive: true });
copyFileSync(from, join(to, "mermaid.min.js"));
