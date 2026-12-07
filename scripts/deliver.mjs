#!/usr/bin/env node
// Delivers this checkout's build into a release folder (ADR 0444: build in
// the checkout, deliver only the runtime; systemd and nginx point at the release folder alone, the
// checkout may go afterwards). deploy/update.sh runs it after the build:
//
//   node scripts/deliver.mjs --to /opt/academy/portal/releases/<commit>
//
// Into the folder: the built code (dist, .next), the static files, the migrations and deploy/ (the
// update's companions and their files), then the production dependencies (pnpm install --prod from
// the same lockfile) and a check that each of them loads. Not into it: .git, node_modules of the
// build, tests, docs, CI, the settings (.env files), the bundled apps' sources. Its
// .release/manifest.json names the commit. The folder appears only when it is complete (built in
// <folder>.new, then renamed).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Never delivered, wherever they are. */
const ALWAYS_OUT = new Set(["node_modules", ".git", ".turbo", "coverage", ".DS_Store", "__tests__"]);
const SETTINGS = /^\.env(\..+)?$/;
/**
 * Not runtime: what the build or CI needs, and the sources the build bundled into dist (the API, the
 * relay and the connector host bundle everything, tsup noExternal). The workspace packages' and the
 * web app's sources stay: Next and the connectors may read them.
 */
export const RUNTIME_OUT = [
  "docs",
  "reports",
  ".gitea",
  ".github",
  ".cache",
  ".ci",
  ".local",
  ".claude",
  "infra/ci",
  "apps/api/src",
  "apps/api/test",
  "apps/api/coverage",
  "apps/relay/src",
  "apps/relay/test",
  "apps/connector-host/src",
  "apps/connector-host/test",
  "apps/web/.next/cache",
  "apps/web/test",
  "apps/docs/src",
  "deploy/docker/.env",
  "deploy/docker/api.env",
  "deploy/docker/.installed",
  "deploy/docker/sites",
];
/** The packages whose production dependencies must load (as the release's load check did). */
export const LOAD_CHECK = ["apps/api", "apps/connector-host", "apps/relay", "apps/web"];

/** Whether a checkout path (relative, with "/") goes into the release folder. */
export function delivered(rel, exclude = RUNTIME_OUT) {
  if (rel === "" || rel === ".") return true;
  const parts = rel.split("/");
  for (const [i, part] of parts.entries()) {
    // Next's aliases of its external packages (symlinks into node_modules) are runtime.
    if (part === "node_modules" && parts[i - 1] === ".next") continue;
    if (ALWAYS_OUT.has(part)) return false;
    if (SETTINGS.test(part) && part !== ".env.example" && !part.endsWith(".example")) return false;
  }
  if (/\.test\.[cm]?[jt]sx?$/.test(rel)) return false;
  return !exclude.some((e) => rel === e || rel.startsWith(`${e}/`));
}

const BASH =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (${r.status ?? r.signal})`);
}
const out = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" }).stdout.trim();

function main() {
  const args = process.argv.slice(2);
  const to = args[args.indexOf("--to") + 1];
  if (!args.includes("--to") || !to) throw new Error("usage: deliver.mjs --to <release folder>");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const target = resolve(to);
  const commit = out("git", ["-c", `safe.directory=${root}`, "-C", root, "rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`${root} isn't a checkout with a commit`);
  if (existsSync(join(target, ".release/manifest.json"))) {
    console.log(`release ${commit}: ${target} is there already`);
    return;
  }
  const stage = `${target}.new`;
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(join(stage, ".release"), { recursive: true });
  cpSync(root, stage, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => delivered(relative(root, src).split(sep).join("/")),
  });
  // The production dependencies from the same lockfile and store as the build's, then each loaded once.
  run(
    BASH,
    [
      "-euo",
      "pipefail",
      "-c",
      ["pnpm install --prod --frozen-lockfile", `node scripts/release/load-check.mjs ${LOAD_CHECK.join(" ")}`].join(
        "\n",
      ),
    ],
    { cwd: stage, env: { ...process.env, CI: "true" } },
  );
  writeFileSync(
    join(stage, ".release/manifest.json"),
    `${JSON.stringify(
      {
        format: 2,
        repo: "portal",
        commit,
        builtAt: new Date().toISOString(),
        ci: null,
        node: process.version,
        pnpm: out("pnpm", ["-v"]),
      },
      null,
      2,
    )}\n`,
  );
  rmSync(target, { recursive: true, force: true });
  renameSync(stage, target);
  console.log(`release ${commit}: delivered to ${target}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
