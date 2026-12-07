#!/usr/bin/env node
// The web app's development server, started from anywhere: `node <checkout>/apps/web/scripts/dev.mjs --port 3115`.
// It does what `pnpm dev` does, in apps/web: Help reads the handbooks relative to the working directory
// (src/help/load.ts, `../docs/src/content/docs`), so a launcher that starts `next dev <apps/web>` from another
// folder finds no handbooks. Arguments go to `next dev` (without them: --port 3000). Development only.
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));
process.chdir(web);
for (const copy of ["copy-mediapipe.mjs", "copy-excalidraw.mjs", "copy-mermaid.mjs"])
  execFileSync(process.execPath, [`scripts/${copy}`], { stdio: "inherit" });

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const args = process.argv.slice(2);
const child = spawn(process.execPath, [next, "dev", ...(args.length ? args : ["--port", "3000"])], {
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
