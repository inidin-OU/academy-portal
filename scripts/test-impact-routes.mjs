#!/usr/bin/env node
// Whether a branch changes a route (ADR 0538, 0539), without the test impact map: the pre-push check's tests of
// the change then add mcp.test.ts and openapi.test.ts. The rules of the CI's choice (scripts/test-impact.mjs): a
// route's own lines, a constant outside the functions of a file with routes, a new or removed file with routes,
// the contracts and the MCP tools (ROUTE_SHAPES).
//
//   node scripts/test-impact-routes.mjs [--base <ref>]   the two test files (from apps/api), or nothing; why on stderr
//
// The working tree against <base> (default: the merge base with gitea/main), uncommitted changes included.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { changedLines, placeChanges, ROUTE_SHAPES, splitDiff } from "./test-impact.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The test files a route change adds to the tests of the change, from apps/api. */
export const CHANGE_ROUTE_TESTS = ["test/mcp.test.ts", "test/openapi.test.ts"];

const API_CODE = /^apps\/api\/src\/.*\.(ts|tsx|mts|js|mjs)$/;

/**
 * Why the changes touch a route, or null. `changes`: [{ status, file }]; `diffOf(file)`: its -U0 diff;
 * `read(file)` the file now, `readOld(file)` before the change.
 */
export function routeChange({ changes, diffOf, read, readOld }) {
  for (const { status, file } of changes) {
    if (ROUTE_SHAPES.some((p) => p.test(file))) return `${file} shapes the routes' description`;
    if (!API_CODE.test(file)) continue;
    if (status === "D") {
      if (placeChanges(readOld(file), [], file).hasRoutes) return `${file}, a file with routes, is gone`;
      continue;
    }
    if (status === "A") {
      if (placeChanges(read(file), [], file).hasRoutes) return `${file} is new, with routes`;
      continue;
    }
    const { routes, topLevel, hasRoutes } = placeChanges(read(file), changedLines(diffOf(file)), file);
    if (routes) return `${file} changes a route's path, schema or options`;
    if (topLevel && hasRoutes) return `${file} changes a constant of a file with routes`;
  }
  return null;
}

function main(args) {
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).trim();
  const i = args.indexOf("--base");
  const base = i >= 0 ? args[i + 1] : git("merge-base", "gitea/main", "HEAD");
  const changes = git("diff", "--name-status", "--no-renames", base)
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [status, file] = line.split("\t");
      return { status: status[0], file };
    });
  let diffs;
  const why = routeChange({
    changes,
    diffOf: (file) => (diffs ??= splitDiff(git("diff", "-U0", "--no-renames", base)))[file] ?? "",
    read: (file) => readFileSync(join(root, file), "utf8"),
    readOld: (file) => git("show", `${base}:${file}`),
  });
  if (!why) return;
  console.error(`a route changes: ${why}`);
  console.log(CHANGE_ROUTE_TESTS.join(" "));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main(process.argv.slice(2));
