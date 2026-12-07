// The test impact map (ADR 0361): with IMPACT_MAP_DIR set, each test file records which functions of
// our own code it ran. V8's precise coverage counts calls; the counters are reset once the file's
// modules are loaded, so loading the app (which every file does) doesn't count, only what the file's
// hooks and tests run. scripts/test-impact.mjs turns the records into the map. Without
// IMPACT_MAP_DIR this file does nothing.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { Session } from "node:inspector/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect } from "vitest";

const dir = process.env.IMPACT_MAP_DIR;
// The repository: the folder above apps/ (from this file), and two up from apps/api where the tests run,
// each also with links resolved (a runner's workspace may be reached through one). Only to name files.
const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const here = fileURLToPath(import.meta.url); // <repo>/apps/api/test/impact-setup.ts
const roots = [
  ...new Set(
    [dirname(dirname(dirname(dirname(here)))), resolve(process.cwd(), "..", "..")].flatMap((r) => [r, real(r)]),
  ),
];

/** A repository file of ours from a script URL, or null (dependencies, Node's own, generated code). */
function repoFile(url: string): string | null {
  let path: string;
  try {
    path = url.startsWith("file:") ? fileURLToPath(url) : url;
  } catch {
    return null;
  }
  if (!/^([A-Za-z]:)?[\\/]/.test(path)) return null;
  for (const root of roots) {
    const rel = relative(root, path).split("\\").join("/");
    if (rel.startsWith("..") || /^[A-Za-z]:/.test(rel)) continue;
    return rel.includes("node_modules/") || !/\.(ts|tsx|mts|js|mjs)$/.test(rel) ? null : rel;
  }
  return null;
}

if (dir) {
  const session = new Session();
  session.connect();
  await session.post("Profiler.enable");
  await session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: false });

  // Runs before the file's own hooks: from here on only what the file does is counted.
  beforeAll(async () => {
    await session.post("Profiler.takePreciseCoverage");
  });

  afterAll(async () => {
    const { result } = await session.post("Profiler.takePreciseCoverage");
    await session.post("Profiler.stopPreciseCoverage");
    session.disconnect();
    const ran: Record<string, string[]> = {};
    for (const script of result) {
      const file = repoFile(script.url);
      if (!file) continue;
      // A function by its name and where it starts in the loaded code (the same in every worker).
      const fns = script.functions
        .filter((f) => f.ranges[0]!.count > 0)
        .map((f) => `${f.functionName}@${f.ranges[0]!.startOffset}`);
      if (fns.length) ran[file] = [...new Set([...(ran[file] ?? []), ...fns])];
    }
    const testPath = expect.getState().testPath ?? "";
    const testFile = repoFile(testPath) ?? `unknown-${process.pid}-${Date.now()}`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${testFile.replace(/[^A-Za-z0-9._-]/g, "_")}.json`),
      JSON.stringify({ test: testFile, ran, ...(testFile.startsWith("unknown") ? { testPath, roots } : {}) }),
    );
  });
}
