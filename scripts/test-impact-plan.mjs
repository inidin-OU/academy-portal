/**
 * The CI steps a pull request runs besides the API test files (ADR 0391), from scripts/test-impact.mjs's choice.
 * Kept apart from the choice's rules: it reads select()'s result, the changed paths, the source files and the map.
 */

/**
 * What else the run needs besides the API test files (ADR 0391), for a pull request: the steps that
 * test only one area run when the choice holds that area's test file or when everything runs.
 * `changes` is the changed file list, `selection` select()'s result, `ffmpegTests` the test files that
 * reach ffmpeg (themselves or through the source files that call it).
 */
export function plan(selection, changes, ffmpegTests = []) {
  const everything = selection.mode !== "some";
  const chosen = new Set(selection.tests ?? []);
  const has = (t) => everything || chosen.has(t);
  const files = changes.map((c) => c.file);
  return {
    api: everything ? "all" : chosen.size ? "some" : "none",
    learningStandards: has("apps/api/test/learning-tools.test.ts") || has("apps/api/test/learning-packages.test.ts"),
    labs: has("apps/api/test/labs.test.ts"),
    failover:
      files.some((f) => f.startsWith("apps/api/src/db/")) ||
      files.some((f) => /^infra\/ci\/|^apps\/api\/scripts\/failover-drill\.ts$/.test(f)),
    ffmpeg: everything || ffmpegTests.some((t) => chosen.has(t)),
    dependencies: files.some((f) =>
      /^pnpm-lock\.yaml$|(^|\/)package\.json$|^pnpm-workspace\.yaml$|^scripts\/vulnerability-check\.mjs$|^security\//.test(
        f,
      ),
    ),
    // The other packages' tests: only the changed ones and their dependents (pnpm's "...[origin/main]")
    // when every change lies in a package, in docs/ (which the docs site copies in) or in a script
    // only API tests use; anything else at the root may reach every package.
    packages:
      !everything &&
      files.length > 0 &&
      files.every((f) => PACKAGE_DIR.test(f) || f.startsWith("docs/") || API_ONLY_SCRIPTS.includes(f))
        ? "changed"
        : "all",
    docs: files.some((f) => f.startsWith("docs/")),
  };
}

const PACKAGE_DIR = /^(apps|packages|connectors|integrations)\/[^/]+\//;
/** Root scripts that only CI and the API's tests run (each has its API test). */
const API_ONLY_SCRIPTS = [
  "scripts/test-impact.mjs",
  "scripts/test-impact-store.mjs",
  "scripts/test-impact-users.mjs",
  "scripts/ci-changes.mjs",
  "scripts/workflow-keys.mjs",
];

/** The test files that reach ffmpeg: they name it, or the map has them run a source file that calls it. */
export function ffmpegTests(map, sourceFiles, read) {
  const calls = /\bff(mpeg|probe)\b/;
  const out = new Set();
  for (const f of sourceFiles) {
    let text = "";
    try {
      text = read(f);
    } catch {
      continue;
    }
    if (!calls.test(text)) continue;
    if (/^apps\/api\/test\/.*\.test\.ts$/.test(f)) out.add(f);
    else for (const i of map?.sources?.[f] ?? []) out.add(map.tests[i]);
  }
  return [...out].sort();
}
