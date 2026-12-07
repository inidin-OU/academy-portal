#!/usr/bin/env node
// The test impact map (ADR 0361): which API test file runs which of the repository's source files, measured on main,
// and from it the test files a change needs.
//
//   node scripts/test-impact.mjs build <records dir> <map.json> [--commit <sha>]
//     Turns the records apps/api/test/impact-setup.ts wrote (one per test file) into the map.
//   node scripts/test-impact.mjs select --map <map.json> [--base <ref>] [--head <ref>] [--out <selection.json>]
//       [--github-output <file>]
//     The test files the changes since <base> need, or "all" and why, and which of CI's other steps run.
//   node scripts/test-impact.mjs check <selection.json> <vitest json report>
//     After a run of the whole suite: did the selection hold every test file that failed?
//   Main's newest map lives on its own branch (scripts/test-impact-store.mjs, ADR 0531).
//
// Main's runs build the map. A pull request runs only the chosen API test files when the choice is
// "some" (ADR 0391); "all", or any error here, runs the whole suite. Main always runs the whole suite.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OUTSIDE_API, REPO_FILE_TESTS } from "./ci-changes.mjs";
import { distrust, readMap } from "./test-impact-store.mjs";
import { importers, usersOf } from "./test-impact-users.mjs";
import { migrationChange, startChange } from "./test-impact-narrow.mjs";
import { changedLines, placeChanges } from "./test-impact-places.mjs";
import { ffmpegTests, plan } from "./test-impact-plan.mjs";

export { changedLines, placeChanges } from "./test-impact-places.mjs";
export { ffmpegTests, plan } from "./test-impact-plan.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = "apps/api/test/impact-baseline.test.ts";
/** Above this share of all test files a selection gains little: everything runs. */

/** Changes that reach every test: the toolchain, the test setup, the CI itself. */
export const ALL_TESTS = [
  /(^|\/)package\.json$/,
  /^pnpm-(lock|workspace)\.yaml$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^\.nvmrc$/,
  /^patches\//,
  /^\.gitea\//,
  /^infra\/ci\//,
  /^apps\/api\/vitest\.config\.ts$/,
  /^apps\/api\/tsup\.config\.ts$/,
];

const CODE = /\.(ts|tsx|mts|js|mjs)$/;

/**
 * Test files that read the whole tree as text (an operator's names, paths outside apps/api), not
 * through the functions they run: picked for every change under apps/ or packages/.
 */
export const TREE_TESTS = ["apps/api/test/operator.test.ts", "apps/api/test/ci-changes.test.ts"];

/**
 * Test files that go through every registered route (sign-in on each, the OpenAPI reference, the MCP
 * tools' coverage): picked when a route is added, removed, or its path, schema or options change.
 */
export const ROUTE_TESTS = [
  "apps/api/test/signed-in-only.test.ts",
  "apps/api/test/openapi.test.ts",
  "apps/api/test/mcp.test.ts",
  "apps/api/test/mcp-stable.test.ts",
];

/**
 * Files whose start code shapes the whole app (app.ts and its route groups in register/, config.ts and the parts its
 * loader assembles the configuration from, config-<part>.ts): a change in one of their functions that runs at start
 * runs everything. Elsewhere a route plugin (a function that registers routes) runs at start too, but a change in it
 * concerns its own routes: the tests that run the file and ROUTE_TESTS.
 */
export const CORE_START = [/^apps\/api\/src\/((app|config(-\w+)?|services)\.ts$|register\/|db\/)/];

/** A test file reads migrations as text when it names their folder. */
const READS_MIGRATIONS = /migrations\//;

// ---------------------------------------------------------------------------------------------- build

/** The map from the records: per source file the test files that ran some of its functions beyond the baseline. */
export function buildMap(records, commit = "") {
  const base = records.find((r) => r.test === BASELINE);
  if (!base) {
    const names = records.map((r) => (r.testPath ? `${r.test} (${r.testPath}; roots ${r.roots?.join(", ")})` : r.test));
    throw new Error(
      `no record of ${BASELINE}: the map needs it (${records.length} records: ${names.slice(0, 5).join(", ")}${names.length > 5 ? ", …" : ""})`,
    );
  }
  const baseKeys = new Set();
  const baselineNames = {};
  for (const [file, fns] of Object.entries(base.ran)) {
    for (const key of fns) baseKeys.add(`${file}|${key}`);
    baselineNames[file] = [...new Set(fns.map((key) => key.slice(0, key.lastIndexOf("@"))).filter(Boolean))].sort();
  }
  const tests = records
    .map((r) => r.test)
    .filter((t) => t !== BASELINE && !t.startsWith("unknown"))
    .sort();
  const index = new Map(tests.map((t, i) => [t, i]));
  const sources = {};
  for (const r of records) {
    const i = index.get(r.test);
    if (i === undefined) continue;
    for (const [file, fns] of Object.entries(r.ran)) {
      if (file === r.test || !fns.some((key) => !baseKeys.has(`${file}|${key}`))) continue;
      (sources[file] ??= []).push(i);
    }
  }
  for (const list of Object.values(sources)) list.sort((a, b) => a - b);
  return { version: 1, commit, created: new Date().toISOString(), tests, sources, baselineNames };
}

function readRecords(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

// --------------------------------------------------------------------------------------------- select

/**
 * Whether a migration only adds (tables, columns, indexes, rows, grants): anything else may change what existing
 * code sees.
 */
export function additiveMigration(sql) {
  const text = sql
    .replace(/--[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .toLowerCase();
  return !/\b(drop|rename|truncate|alter\s+column|alter\s+type|update\s+\w|delete\s+from|replace\s+function|create\s+or\s+replace|revoke|disable|set\s+not\s+null|add\s+constraint|validate\s+constraint)\b/.test(
    text,
  );
}

/**
 * Files that shape every route's description without registering one: the request and response schemas
 * (the OpenAPI reference is built from them) and the MCP tools (each route needs a tool or a reason, ADR 0175).
 * A change in them picks ROUTE_TESTS.
 */
export const ROUTE_SHAPES = [/^packages\/contracts\/src\//, /^apps\/api\/src\/modules\/mcp\//];

/** A file that shapes every route's description (ROUTE_SHAPES) picks ROUTE_TESTS, and says so. */
function routeShapes(file, { picked, notes }) {
  if (!ROUTE_SHAPES.some((p) => p.test(file))) return;
  ROUTE_TESTS.forEach((t) => picked.add(t));
  notes.push(`${file}: shapes the routes' description; the tests that go through every route`);
}
function git(...args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 << 20,
  }).trim();
}

/**
 * The chosen test files that exist on the branch (a listed or mapped one may be gone), sorted, with every API test
 * file the map doesn't know yet (added or split after the night that built it), noted in `notes`: a test is never
 * left out only because no night has recorded what it runs. When everything runs they are part of the shadow.
 */
function chosenFiles(picked, testFiles, map, notes) {
  const known = new Set(map.tests);
  const unknown = testFiles.filter((t) => !known.has(t) && !t.endsWith("impact-baseline.test.ts"));
  if (unknown.length) notes.push(`${unknown.length} test file(s) the map doesn't know yet: they run`);
  const present = new Set(testFiles);
  return [...new Set([...picked, ...unknown])].filter((t) => !testFiles.length || present.has(t)).sort();
}

/** Adds the tests for direct and second-level importers of changed top-level code. */
function addImporterTests(file, ctx) {
  const { sourceFiles, readImports, touching, picked } = ctx;
  const deps = (ctx.importers ??= importers(sourceFiles, readImports));
  let level = new Set([file]);
  for (let depth = 0; depth < 2; depth++) {
    const next = new Set();
    for (const f of level) {
      for (const user of deps[f] ?? []) next.add(user);
    }
    for (const f of next) touching(f).forEach((t) => picked.add(t));
    level = next;
  }
}

/** Selects coverage for an added, deleted or modified source file. */
function sourceTests(file, status, ctx) {
  const { touching, picked, map, read, notes, diffOf } = ctx;
  const tests = touching(file);
  routeShapes(file, ctx);
  if (status === "D") {
    tests.forEach((t) => picked.add(t));
    // Its routes are gone.
    if (file.startsWith("apps/api/src/")) ROUTE_TESTS.forEach((t) => picked.add(t));
    return;
  }
  if (status === "A" && !map.sources[file] && !map.baselineNames[file]) {
    if (file.startsWith("apps/api/src/") && placeChanges(read(file), [], file).hasRoutes) {
      ROUTE_TESTS.forEach((t) => picked.add(t));
      notes.push(
        `${file}: new, with routes; the tests that go through every route, the rest come with the files that use it`,
      );
    } else notes.push(`${file}: new; tests come with the files that use it`);
    return;
  }
  const { names, topLevel, routes, plugins, hasRoutes } = placeChanges(read(file), changedLines(diffOf(file)), file);
  const atStart = new Set(map.baselineNames[file] ?? []);
  const startFns = names.filter((n) => n && atStart.has(n));
  const core = CORE_START.some((p) => p.test(file));
  const blocking = startFns.find((n) => core || !plugins.includes(n));
  if (blocking) startChange(file, blocking, core, [...ROUTE_TESTS, BASELINE], ctx);
  else if (startFns.length)
    notes.push(
      `${file}: ${startFns.join(", ")}() register routes when the app starts; the tests that run the file and go through every route`,
    );
  // A routes file changed outside its functions: a schema or option constant its routes may use.
  if (routes || startFns.length || (topLevel && hasRoutes)) ROUTE_TESTS.forEach((t) => picked.add(t));
  tests.forEach((t) => picked.add(t));
  if (topLevel) {
    // A constant is read where it is used: the tests of the files that import it (and theirs, two levels).
    addImporterTests(file, ctx);
    notes.push(`${file}: changed outside a function; the tests of its importers too`);
  }
  if (!tests.length && !topLevel) notes.push(`${file}: no API test runs the changed part`);
}

/** Applies repository, migration and runtime rules to one changed path. */
function selectChange({ file, status }, ctx) {
  const { runAll, picked, naming, notes } = ctx;
  if (ALL_TESTS.some((p) => p.test(file))) {
    runAll(`${file} reaches every test`);
    return;
  }
  if (/^(apps|packages)\//.test(file)) TREE_TESTS.forEach((t) => picked.add(t));
  naming(file).forEach((t) => picked.add(t));
  if (/^apps\/api\/test\/.*\.test\.ts$/.test(file)) {
    if (status !== "D") picked.add(file);
    return;
  }
  if (usersOf(file, status, ctx)) return; // a test helper or fixture, a file read at run time (ADR 0531)
  if (OUTSIDE_API.some((p) => p.test(file))) {
    for (const t of REPO_FILE_TESTS) picked.add(posix.join("apps/api", t));
    return;
  }
  if (/^apps\/api\/migrations\/.*\.sql$/.test(file)) {
    ctx.migrations = true;
    migrationChange(file, status, additiveMigration, ctx);
    return;
  }
  if (!CODE.test(file)) {
    notes.push(`${file}: not code the API tests run`);
    return;
  }
  sourceTests(file, status, ctx);
}

/**
 * The test files the changes need. `changes` is [{ status, file }] (git's A/M/D); `diffOf(file)` gives a
 * file's -U0 diff, `read(file)` its new content, `sourceFiles` all the repository's code files (for importers).
 */
export function select({ map, changes, diffOf, read, sourceFiles, readImports = read, now = Date.now() }) {
  const all = (reason) => ({ mode: "all", reason, tests: [], notes: [] });
  // A missing, broken, old or foreign map never chooses fewer tests (ADR 0531).
  const doubt = distrust(map, sourceFiles, now);
  if (doubt) return all(doubt);
  if (changes.length === 0) return all("no changed files found");

  // A rule that runs everything is noted and the choice goes on without that file: what the rules would
  // pick anyway (the shadow) is checked against the whole suite too, to see where a fallback could go.
  let fallback = null;
  const runAll = (reason) => {
    fallback ??= reason;
  };
  const picked = new Set();
  const notes = [];
  const touching = (file) => (map.sources[file] ?? []).map((i) => map.tests[i]);
  const testFiles = sourceFiles.filter((f) => /^apps\/api\/test\/.*\.test\.ts$/.test(f));
  const textOf = new Map();
  const testText = (f) => {
    if (!textOf.has(f)) {
      try {
        textOf.set(f, readImports(f));
      } catch {
        textOf.set(f, "");
      }
    }
    return textOf.get(f);
  };
  // A test file that names a changed file's path reads it as text (config-doc reads src/config.ts).
  const naming = (file) => {
    const rel = file.startsWith("apps/api/") ? file.slice("apps/api/".length) : file;
    return testFiles.filter((t) => t !== file && testText(t).includes(rel));
  };
  const ctx = {
    testFiles,
    sourceFiles,
    read,
    readImports,
    text: testText,
    touching,
    naming,
    picked,
    notes,
    runAll,
    map,
    diffOf,
    migrations: false,
  };
  for (const change of changes) selectChange(change, ctx);
  if (ctx.migrations) {
    // The tests that read migrations as text, and at least one test that runs them all (each run migrates).
    testFiles.filter((t) => READS_MIGRATIONS.test(testText(t))).forEach((t) => picked.add(t));
  }
  const tests = chosenFiles(picked, testFiles, map, notes);
  // No share of the files runs everything any more (ADR 0539): with shared modules the whole suite takes about as
  // long as most of it, and a choice is never more than the suite.
  const total = map.tests.length || 1;
  if (fallback) return { ...all(fallback), notes, shadow: tests };
  return { mode: "some", reason: `${tests.length} of ${total} test files`, tests, notes };
}

/** One diff of all files, split by file (one git call instead of one per file). */
export function splitDiff(diff) {
  const out = {};
  for (const part of diff.split(/^(?=diff --git )/m)) {
    const m = part.match(/^diff --git a\/(.+?) b\/(.+)$/m);
    if (m) out[m[2]] = part;
  }
  return out;
}

function selectCli(args) {
  const opt = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const mapFile = opt("map");
  const head = opt("head") ?? "HEAD";
  let map = null;
  try {
    if (mapFile && existsSync(mapFile)) map = readMap(readFileSync(mapFile, "utf8")).map ?? null;
  } catch {
    map = null;
  }
  let result;
  let changes = [];
  let sourceFiles = [];
  try {
    const from = git("merge-base", opt("base") ?? "origin/main", head);
    changes = git("diff", "--name-status", "--no-renames", from, head)
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [status, file] = line.split("\t");
        return { status: status[0], file };
      });
    let diffs;
    sourceFiles = git(
      "ls-files",
      "apps/api/src",
      "apps/api/test",
      "apps/api/scripts",
      "packages",
      "connectors",
      "scripts",
    )
      .split("\n")
      .filter((f) => CODE.test(f));
    result = select({
      map,
      changes,
      diffOf: (file) => (diffs ??= splitDiff(git("diff", "-U0", "--no-renames", from, head)))[file] ?? "",
      read: (file) => (head === "HEAD" ? readFileSync(join(root, file), "utf8") : git("show", `${head}:${file}`)),
      sourceFiles,
      // The imports from the checkout as it is (quick; they rarely differ from <head>'s).
      readImports: (file) => readFileSync(join(root, file), "utf8"),
    });
    result.changed = changes.length;
  } catch (error) {
    result = {
      mode: "all",
      reason: `the changes could not be read (${String(error.message ?? error).split("\n")[0]})`,
      tests: [],
      notes: [],
    };
  }
  result.map = map ? { commit: map.commit, created: map.created, tests: map.tests.length } : null;
  console.log(
    `test impact: ${result.mode === "all" ? "all test files" : result.reason}${result.mode === "all" ? ` (${result.reason})` : ""}`,
  );
  for (const note of result.notes) console.log(`  note: ${note}`);
  if (result.mode === "some") console.log(`  ${result.tests.join("\n  ")}`);
  else if (result.shadow)
    console.log(
      `  without that fallback the rules would pick ${result.shadow.length} test files (checked after the suite)`,
    );
  let steps;
  try {
    steps = plan(
      result,
      changes,
      ffmpegTests(map, sourceFiles, (f) => readFileSync(join(root, f), "utf8")),
    );
  } catch (error) {
    steps = plan({ mode: "all", tests: [] }, changes);
    console.log(`  the steps' plan failed (${String(error.message ?? error).split("\n")[0]}): every step runs`);
  }
  result.plan = steps;
  console.log(
    `  steps: ${Object.entries(steps)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ")}`,
  );
  const out = opt("out");
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(out, JSON.stringify(result, null, 2));
  }
  // For CI's later steps (ADR 0391): what they run. Without these lines every step runs.
  const ghOut = opt("github-output");
  if (ghOut) {
    const tests = result.mode === "some" ? result.tests.map((t) => t.replace(/^apps\/api\//, "")).join(" ") : "";
    const lines = [
      `api=${steps.api}`,
      `api_tests=${tests}`,
      ...["learningStandards", "labs", "failover", "ffmpeg", "dependencies", "packages", "docs"].map(
        (k) => `${k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}=${steps[k]}`,
      ),
    ];
    appendFileSync(ghOut, `${lines.join("\n")}\n`);
  }
}

// ---------------------------------------------------------------------------------------------- check

/** The test files a vitest JSON report has as failed, relative to the repository. */
export function failedFiles(report) {
  return (report.testResults ?? [])
    .filter((r) => r.status === "failed")
    .map((r) => relative(root, r.name).split("\\").join("/"))
    .sort();
}

/** Failed test files the selection would have left out. */
export function misses(selection, failed) {
  if (selection.mode !== "some") return [];
  const picked = new Set(selection.tests);
  return failed.filter((f) => !picked.has(f));
}

function checkCli([selectionFile, reportFile]) {
  if (!selectionFile || !existsSync(selectionFile)) return console.log("test impact check: no selection");
  if (!reportFile || !existsSync(reportFile)) return console.log("test impact check: no test report");
  const selection = JSON.parse(readFileSync(selectionFile, "utf8"));
  const failed = failedFiles(JSON.parse(readFileSync(reportFile, "utf8")));
  const missed = misses(selection, failed);
  const what =
    selection.mode === "some"
      ? `${selection.tests.length} of ${selection.map?.tests ?? "?"} test files`
      : `all (${selection.reason})`;
  console.log(`test impact check: would run ${what}; ${failed.length} failed, ${missed.length} of them not selected`);
  for (const file of missed) console.log(`::warning::the test impact selection would have missed ${file}`);
  // A fallback ran everything: would the rules alone have held the failed files?
  if (selection.mode !== "some" && Array.isArray(selection.shadow)) {
    const shadowMissed = misses({ mode: "some", tests: selection.shadow }, failed);
    console.log(
      `test impact shadow: without the fallback the rules pick ${selection.shadow.length} test files; ${failed.length} failed, ${shadowMissed.length} of them not picked`,
    );
    for (const file of shadowMissed)
      console.log(`::notice::without its fallback the test impact choice would have missed ${file}`);
  }
}

// ----------------------------------------------------------------------------------------------- main

function main([command, ...args]) {
  if (command === "build") {
    const [dir, out] = args;
    const i = args.indexOf("--commit");
    const map = buildMap(readRecords(dir), i >= 0 ? args[i + 1] : "");
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(out, JSON.stringify(map));
    console.log(
      `test impact map: ${map.tests.length} test files, ${Object.keys(map.sources).length} source files, ${Object.keys(map.baselineNames).length} run at start`,
    );
  } else if (command === "select") selectCli(args);
  else if (command === "check") checkCli(args);
  else {
    console.error(
      "usage: test-impact.mjs build <dir> <map.json> [--commit sha] | select --map <map.json> [--base ref] [--out file] | check <selection.json> <report.json>",
    );
    process.exit(2);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main(process.argv.slice(2));
