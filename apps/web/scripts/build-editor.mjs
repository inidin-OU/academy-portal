// Builds the video editor behind Studio → Edit: OpenReel (MIT, github.com/Augani/openreel-video) at
// the commit pinned in editor/openreel.json, with the Academy's changes (editor/academy.patch:
// opening recordings, saving exports to the Studio library, no service worker, no Google fonts, nothing
// loaded from another host: ADR 0334, LR5), into public/editor/. Its program files (MediaBunny, the
// ffmpeg core, MediaPipe, the ONNX runtime) are copied from its packages and its models fetched once
// here, checked against editor/assets.json, so the page loads everything from our host. Only when the
// pin, the patch, the asset list or this script changed; otherwise the last build is kept.
// ACADEMY_SKIP_EDITOR=1 skips it (a quick local build without the editor).
import { execFileSync } from "node:child_process";
import { CHECKED, allowed } from "../../../scripts/licence-check.mjs";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const pin = JSON.parse(readFileSync(join(web, "editor/openreel.json"), "utf8"));
const patchFile = join(web, "editor/academy.patch");
const assetsFile = join(web, "editor/assets.json");
const assets = JSON.parse(readFileSync(assetsFile, "utf8"));
const knownFile = join(web, "editor/audit-known.json");
const id = createHash("sha256")
  .update(pin.commit)
  .update(readFileSync(patchFile))
  .update(readFileSync(assetsFile))
  .update(readFileSync(knownFile))
  .update(readFileSync(fileURLToPath(import.meta.url)))
  .digest("hex")
  .slice(0, 16);
const out = join(web, "public/editor");
const stamp = join(out, ".build-id");

if (process.env.ACADEMY_SKIP_EDITOR === "1") {
  console.log("[editor] skipped (ACADEMY_SKIP_EDITOR=1)");
  process.exit(0);
}
if (existsSync(stamp) && readFileSync(stamp, "utf8").trim() === id) {
  console.log(`[editor] up to date (${id})`);
  process.exit(0);
}

const src = join(web, "../../.cache/openreel");
// Windows runs corepack, npm and npx through the shell (they are .cmd files); their arguments hold no paths.
const viaShell = (cmd) => process.platform === "win32" && ["corepack", "npm", "npx"].includes(cmd);
const run = (cmd, args, cwd = src) => execFileSync(cmd, args, { cwd, stdio: "inherit", shell: viaShell(cmd) });
// OpenReel's own pnpm version, through corepack only: no `npx --yes`, which would fetch
// and run whatever the registry hands out under that name.
try {
  execFileSync("corepack", ["--version"], { stdio: "ignore", shell: process.platform === "win32" });
} catch {
  throw new Error("[editor] corepack is needed to build the editor (Node ships it; `corepack enable`)");
}
const pnpm = (...args) => run("corepack", [`pnpm@${pin.pnpm}`, ...args]);
const pnpmOut = (...args) =>
  execFileSync("corepack", [`pnpm@${pin.pnpm}`, ...args], {
    cwd: src,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    shell: viaShell("corepack"),
  });

console.log(`[editor] building OpenReel ${pin.commit.slice(0, 7)} with the Academy patch (${id})`);
if (!existsSync(join(src, ".git"))) {
  mkdirSync(src, { recursive: true });
  run("git", ["init", "--quiet"]);
  run("git", ["remote", "add", "origin", pin.repository]);
}
run("git", ["fetch", "--quiet", "--depth", "1", "origin", pin.commit]);
run("git", ["checkout", "--quiet", "--force", pin.commit]);
// A clean tree for the patch; installed packages stay (they follow the lockfile).
run("git", ["clean", "-fdq", "-e", "node_modules"]);
run("git", ["apply", "--whitespace=nowarn", patchFile]);
pnpm("install", "--frozen-lockfile");
checkOpenReel();
run("npm", ["run", "build:wasm"], join(src, "packages/core"));
const dist = join(src, "apps/web/dist-academy");
rmSync(dist, { recursive: true, force: true });
pnpm("--dir", "apps/web", "exec", "vite", "build", "--base", "/editor/", "--outDir", "dist-academy", "--emptyOutDir");
checkBundle(dist);

// MediaBunny and the ffmpeg core, which OpenReel otherwise loads from esm.sh and unpkg.com at run time.
const deps = join(src, "packages/core/node_modules");
mkdirSync(join(dist, "vendor/ffmpeg"), { recursive: true });
cpSync(join(deps, "mediabunny/dist/bundles/mediabunny.min.mjs"), join(dist, "vendor/mediabunny.mjs"));
for (const file of ["ffmpeg-core.js", "ffmpeg-core.wasm"])
  cpSync(join(deps, "@ffmpeg/core/dist/esm", file), join(dist, "vendor/ffmpeg", file));
// MediaPipe (person cut-out, face reactions), otherwise from unpkg.com and jsDelivr.
const mediapipe = join(deps, "@mediapipe/tasks-vision");
mkdirSync(join(dist, "vendor/mediapipe"), { recursive: true });
cpSync(join(mediapipe, "vision_bundle.cjs"), join(dist, "vendor/mediapipe/vision_bundle.cjs"));
cpSync(join(mediapipe, "wasm"), join(dist, "vendor/mediapipe/wasm"), { recursive: true });
// The ONNX runtime of transformers.js (local transcription), otherwise from jsDelivr.
const transformers = join(src, "apps/web/node_modules/@huggingface/transformers/dist");
mkdirSync(join(dist, "vendor/transformers"), { recursive: true });
for (const file of readdirSync(transformers).filter((f) => /^ort-wasm.*\.(mjs|wasm)$/.test(f)))
  cpSync(join(transformers, file), join(dist, "vendor/transformers", file));
// The models, otherwise from Google's storage and jsDelivr: fetched once into the cache, each checked.
const models = join(web, "../../.cache/editor-models");
mkdirSync(models, { recursive: true });
mkdirSync(join(dist, "vendor/models"), { recursive: true });
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
for (const m of assets.models) {
  const cached = join(models, m.file);
  if (!existsSync(cached) || sha256(cached) !== m.sha256) await fetchModel(m, cached);
  cpSync(cached, join(dist, "vendor/models", m.file));
}
// The small person model is the Studio's own (public/mediapipe), the same file.
cpSync(join(web, "public/mediapipe/selfie_segmenter.tflite"), join(dist, "vendor/models/selfie_segmenter.tflite"));

rmSync(out, { recursive: true, force: true });
cpSync(dist, out, { recursive: true });
// OpenReel's own hosting files (Cloudflare) mean nothing here: next.config.mjs sets the headers.
rmSync(join(out, "_headers"), { force: true });
rmSync(join(out, "_redirects"), { force: true });
rmSync(join(out, "sw.js"), { force: true });
writeFileSync(stamp, `${id}\n`);
console.log(`[editor] built into public/editor (${id})`);

/**
 * OpenReel's own dependency tree under the same rules as ours (ADR 0322, 0178): no
 * high or critical vulnerability beyond those recorded at the pinned commit (editor/audit-known.json,
 * each a decision to revisit with the next pin), and only licences that may ship with AGPL-3.0-only
 * code. It runs before anything of it is built and names every problem at once.
 */
function checkOpenReel() {
  const known = JSON.parse(readFileSync(knownFile, "utf8"));
  if (known.commit !== pin.commit)
    throw new Error(
      `[editor] editor/audit-known.json is for ${known.commit}, the pin is ${pin.commit}: review OpenReel's advisories again`,
    );
  const accepted = new Set(known.advisories.map((a) => a.id));
  const pending = new Set((known.licences ?? []).map((l) => `${l.package} ${l.licence}`));
  let audit;
  try {
    audit = pnpmOut("audit", "--prod", "--json");
  } catch (err) {
    // pnpm audit exits non-zero when it finds something; its report is still on stdout.
    audit = String(err.stdout ?? "");
    if (!audit.trim()) throw new Error(`[editor] pnpm audit of OpenReel failed: ${err.message}`);
  }
  const advisories = Object.values(JSON.parse(audit).advisories ?? {});
  const serious = advisories.filter((a) => ["high", "critical"].includes(String(a.severity).toLowerCase()));
  const blocking = serious.filter((a) => !accepted.has(String(a.github_advisory_id ?? a.id)));
  const problems = [];
  if (blocking.length)
    problems.push(
      `new vulnerabilities: ${blocking.map((a) => `${a.module_name} ${a.github_advisory_id ?? a.id} (${a.severity})`).join(", ")}`,
    );
  const byLicence = JSON.parse(pnpmOut("licenses", "list", "--prod", "--json"));
  const refused = [];
  for (const [licence, packages] of Object.entries(byLicence)) {
    if (allowed(licence)) continue;
    // A package recorded with exactly this licence was reviewed and is let through (editor/audit-known.json).
    for (const p of packages)
      if (!(p.name in CHECKED) && !pending.has(`${p.name} ${licence}`)) refused.push(`${p.name} (${licence})`);
  }
  if (refused.length) problems.push(`licences that may not go with AGPL-3.0-only: ${refused.join(", ")}`);
  if (problems.length) throw new Error(`[editor] OpenReel's tree: ${problems.join("; ")}`);
  console.log(
    `[editor] OpenReel's tree: ${serious.length} high or critical advisories and ${pending.size} licences, all recorded in editor/audit-known.json; ${advisories.length - serious.length} advisories below high`,
  );
}

/**
 * What must never be in the built editor: GSAP (its own licence), the
 * Paper shaders (PolyForm Shield, not open source) and img.ly's background removal, which would load
 * its models from img.ly's servers (browsers talk only to ours). Each would come back with a new pin
 * or a patch that brings it in again.
 */
function checkBundle(dir) {
  const banned = [
    ["GreenSock", "GSAP"],
    ["@paper-design", "the Paper shaders"],
    ["staticimgly", "img.ly's model server"],
    ["@imgly/", "img.ly's background removal"],
  ];
  const found = [];
  const walk = (d) => {
    for (const name of readdirSync(d, { withFileTypes: true })) {
      const path = join(d, name.name);
      if (name.isDirectory()) walk(path);
      else if (/\.(m?js|css|html|json|map)$/.test(name.name)) {
        const text = readFileSync(path, "utf8");
        for (const [needle, what] of banned)
          if (text.includes(needle)) found.push(`${what} (${needle}) in ${path.slice(dir.length + 1)}`);
      }
    }
  };
  walk(dir);
  if (found.length) throw new Error(`[editor] the built editor contains what it must not: ${found.join(", ")}`);
  console.log("[editor] bundle check: no GSAP, no Paper shaders, nothing of img.ly");
}

/**
 * Fetches one model into the cache: from its address, else from its mirrors in order (Google's
 * storage refuses some models in some locations, "not available in your location"). Whatever
 * answers must match the SHA-256 in editor/assets.json, so a mirror can't change the file.
 */
async function fetchModel(m, cached) {
  const failures = [];
  for (const url of [m.url, ...(m.mirrors ?? [])]) {
    const res = await fetch(url).catch((err) => ({ ok: false, status: String(err.cause ?? err) }));
    if (!res.ok) {
      failures.push(`${url} answered ${res.status}`);
      continue;
    }
    writeFileSync(`${cached}.part`, Buffer.from(await res.arrayBuffer()));
    const got = sha256(`${cached}.part`);
    if (got !== m.sha256) {
      failures.push(`${url}: SHA-256 ${got}, expected ${m.sha256}`);
      rmSync(`${cached}.part`, { force: true });
      continue;
    }
    renameSync(`${cached}.part`, cached);
    return;
  }
  throw new Error(`[editor] ${m.file}: ${failures.join("; ")}`);
}
