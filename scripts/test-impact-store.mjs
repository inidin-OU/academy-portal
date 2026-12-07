#!/usr/bin/env node
// Main's newest test impact map on a branch of its own (ADR 0531), and the checks a map passes before it
// decides anything. Only node's own modules and git: CI's impact-map-publish job runs this without an install.
//
//   node scripts/test-impact-store.mjs publish <map.json> [--trial]
//     CI's impact-map-publish job only: the map as the one commit of refs/heads/ci/impact-map, pushed with
//     force. --trial: to refs/heads/ci/impact-map-trial, read back, compared, and the trial branch deleted.
//   node scripts/test-impact-store.mjs fetch <map.json> [--remote <name or url>]
//     The newest map, checked, for a pull request's choice and the local pre-push check. Nothing is
//     written when it is missing or not valid: the choice then runs everything.
//
// A map is checked when it is written and when it is read. A broken or foreign map never leads to fewer
// tests: select() runs everything for one (distrust()).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The only refs this script writes: hard-wired, never taken from an argument. */
export const MAP_REF = "refs/heads/ci/impact-map";
export const TRIAL_REF = "refs/heads/ci/impact-map-trial";
const FILE = "impact-map.json";
/** A map larger than this is not read (main's map was about 1 MB on 1 December 2026). */
export const MAX_BYTES = 32 << 20;
/** A map older than this is not used. */
export const MAX_AGE_DAYS = 3;
/** Warn before the selection has to fall back to the full suite. Use the map's own creation time. */
export function freshnessWarning(map, now = Date.now()) {
  if (!map) return "No valid test impact map on ci/impact-map. Check the last nightly build and impact-map-publish.";
  const created = new Date(map.created);
  if (now - created.getTime() <= 2 * 86_400_000) return null;
  return `The test impact map on ci/impact-map is over 48 hours old (created ${created.toISOString()}). Check the last nightly build and impact-map-publish.`;
}

/** Test files on the branch the map doesn't know, above this share: the map is from another tree. */
export const MAX_UNKNOWN_SHARE = 0.2;

const TEST_FILE = /^apps\/api\/test\/[\w@+.-]+(\/[\w@+.-]+)*\.test\.ts$/;
// Relative, forward slashes, no empty, "." or ".." segment.
const REPO_PATH = /^(?!.*(^|\/)\.{1,2}(\/|$))[\w@+.-]+(\/[\w@+.-]+)*$/;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** What is wrong with a map as buildMap writes it, or null: its form, its paths, its numbers. */
export function mapProblem(map) {
  if (!isObject(map)) return "not an object";
  if (map.version !== 1) return `version ${JSON.stringify(map.version)}, not 1`;
  if (typeof map.commit !== "string" || !/^[\w.-]{0,64}$/.test(map.commit)) return "no commit";
  if (typeof map.created !== "string" || Number.isNaN(Date.parse(map.created))) return "no date";
  return testsProblem(map.tests) ?? sourcesProblem(map);
}

function testsProblem(tests) {
  if (!Array.isArray(tests) || !tests.length) return "no test files";
  const bad = tests.find((t) => typeof t !== "string" || !TEST_FILE.test(t));
  if (bad !== undefined) return `not a test file: ${String(bad).slice(0, 80)}`;
  return new Set(tests).size === tests.length ? null : "a test file twice";
}

function sourcesProblem({ tests, sources, baselineNames }) {
  if (!isObject(sources) || !isObject(baselineNames)) return "no sources";
  const inList = (i) => Number.isInteger(i) && i >= 0 && i < tests.length;
  for (const [file, list] of Object.entries(sources)) {
    if (!REPO_PATH.test(file)) return `not a repository path: ${file.slice(0, 80)}`;
    if (!Array.isArray(list) || !list.every(inList)) return `${file}: test numbers outside the list`;
  }
  for (const [file, names] of Object.entries(baselineNames)) {
    if (!REPO_PATH.test(file)) return `not a repository path: ${file.slice(0, 80)}`;
    if (!Array.isArray(names) || !names.every((n) => typeof n === "string")) return `${file}: names that aren't`;
  }
  return null;
}

/** A map from its file's text: `{ map }`, or `{ problem }` for one that is too large, not JSON or not valid. */
export function readMap(text) {
  if (Buffer.byteLength(text) > MAX_BYTES) return { problem: `larger than ${MAX_BYTES >> 20} MB` };
  let map;
  try {
    map = JSON.parse(text);
  } catch {
    return { problem: "not JSON" };
  }
  const problem = mapProblem(map);
  return problem ? { problem } : { map };
}

/**
 * Why a map can't be trusted for this branch, or null. `sourceFiles` are the branch's files (without its API
 * test files the share it knows isn't checked). select() runs everything for any answer.
 */
export function distrust(map, sourceFiles = [], now = Date.now()) {
  const testFiles = sourceFiles.filter((f) => /^apps\/api\/test\/.*\.test\.ts$/.test(f));
  if (!map) return "no test impact map";
  const problem = mapProblem(map);
  if (problem) return `the test impact map is not valid (${problem})`;
  const ageDays = (now - Date.parse(map.created)) / 86_400_000;
  if (!(ageDays <= MAX_AGE_DAYS))
    return `the map is ${Math.floor(ageDays)} days old (from ${map.commit.slice(0, 8) || "?"})`;
  const known = new Set(map.tests);
  const unknown = testFiles.filter((t) => !known.has(t) && !t.endsWith("impact-baseline.test.ts")).length;
  if (testFiles.length && unknown / testFiles.length > MAX_UNKNOWN_SHARE)
    return `the map knows ${testFiles.length - unknown} of the branch's ${testFiles.length} test files`;
  return null;
}

// ------------------------------------------------------------------------------------------- git

function git(args, opts = {}) {
  return execFileSync("git", args, {
    cwd: opts.cwd ?? root,
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" },
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: MAX_BYTES + (1 << 20),
    timeout: 120_000,
  });
}

/** The remote to read from: the given one, else gitea (a developer's checkout), else origin (CI's). */
function remoteOf(given) {
  if (given) return given;
  const names = git(["remote"]).split("\n");
  return names.includes("gitea") ? "gitea" : "origin";
}

/** The map at `ref` of `remote`, read into a ref of our own and removed again: `{ map }` or `{ problem }`. */
function readRemote(remote, ref) {
  const local = "refs/impact-map/fetched";
  try {
    git(["fetch", "--quiet", "--no-tags", remote, `+${ref}:${local}`]);
    return readMap(git(["show", `${local}:${FILE}`]));
  } catch (error) {
    return {
      problem: `not fetched (${
        String(error.stderr || error.message)
          .trim()
          .split("\n")[0]
      })`,
    };
  } finally {
    try {
      git(["update-ref", "-d", local]);
    } catch {
      // there was none
    }
  }
}

function fetchCli(args) {
  const out = args[0];
  const i = args.indexOf("--remote");
  if (!out) throw new Error("usage: test-impact-store.mjs fetch <map.json> [--remote <name or url>]");
  const { map, problem } = readRemote(remoteOf(i >= 0 ? args[i + 1] : undefined), MAP_REF);
  if (args.includes("--warn")) {
    const warning = freshnessWarning(map);
    if (warning) console.warn(`::warning::${warning}`);
  }
  if (problem) {
    console.log(`test impact map: none taken (${problem})`);
    process.exitCode = 1;
    return;
  }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, JSON.stringify(map));
  console.log(`test impact map: built on ${map.commit.slice(0, 8) || "?"} at ${map.created}`);
}

function publishCli(args) {
  const file = args[0];
  const trial = args.includes("--trial");
  if (!file) throw new Error("usage: test-impact-store.mjs publish <map.json> [--trial]");
  const { map, problem } = readMap(readFileSync(file, "utf8"));
  if (problem) throw new Error(`the map is not written: ${problem}`);
  const ref = trial ? TRIAL_REF : MAP_REF;
  const url = git(["remote", "get-url", "origin"]).trim();
  const dir = mkdtempSync(join(tmpdir(), "impact-map-"));
  try {
    git(["init", "--quiet"], { cwd: dir });
    writeFileSync(join(dir, FILE), JSON.stringify(map));
    git(["add", FILE], { cwd: dir });
    const who = ["-c", "user.name=academy-ci", "-c", "user.email=ci@academy.invalid"];
    git([...who, "commit", "--quiet", "-m", `Test impact map of ${map.commit || "?"} (ADR 0531)`], { cwd: dir });
    git(["push", "--quiet", "--force", url, `HEAD:${ref}`], { cwd: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`test impact map: ${ref} holds the map of ${map.commit.slice(0, 8) || "?"}`);
  if (!trial) return;
  // The trial: the same map back, then the trial branch gone.
  const back = readRemote(url, TRIAL_REF);
  git(["push", "--quiet", url, `:${TRIAL_REF}`]);
  if (back.problem || JSON.stringify(back.map) !== JSON.stringify(map))
    throw new Error(`the trial map did not come back unchanged (${back.problem ?? "it differs"})`);
  console.log("test impact map: the trial map came back unchanged; the trial branch is deleted");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === "publish") publishCli(args);
    else if (command === "fetch") fetchCli(args);
    else {
      console.error("usage: test-impact-store.mjs publish <map.json> [--trial] | fetch <map.json> [--remote <r>]");
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(`test-impact-store.mjs: ${error.message}`);
    process.exitCode = 1;
  }
}
