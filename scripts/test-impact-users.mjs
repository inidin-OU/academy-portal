// Who uses a changed file that isn't API source code (ADR 0531), for scripts/test-impact.mjs's choice:
// a helper, fixture or setup file of the API tests, and a file the API reads at run time (a skill's
// SKILL.md, a JSON file under src/). Each answer is `{ all: reason }` (everything runs) or `{ tests, note }`.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The API tests' own helpers, fixtures and setup files: everything under apps/api/test that isn't a test file. */
export const TEST_SUPPORT = /^apps\/api\/test\/(?!.*\.test\.ts$)/;
const VITEST_CONFIG = "apps/api/vitest.config.ts";
// The same as scripts/test-impact.mjs's CODE.
const CODE = /\.(ts|tsx|mts|js|mjs)$/;

/** The test setup files vitest.config.ts names (setupFiles, globalSetup), as repository paths. */
export function setupRoots(configText) {
  return [...configText.matchAll(/["']\.\/(test\/[^"']+\.[cm]?[jt]s)["']/g)].map((m) => `apps/api/${m[1]}`);
}

/**
 * For a changed file that isn't API source code: picks who uses it, or runs everything, and says true; false
 * when the usual rules decide (source code, migrations, files outside apps/api). `ctx` comes from select():
 * testFiles, sourceFiles, read (the branch's file), text (a file as it is, cached), readImports (for who
 * imports whom; kept on ctx), touching(file) (the map's tests of a source file), naming(file) (the test files naming its
 * path), and picked, notes and runAll(reason) to answer in.
 */
export function usersOf(file, status, ctx) {
  let users = null;
  if (TEST_SUPPORT.test(file)) users = testSupportUsers(file, status, ctx);
  else if (file.startsWith("apps/api/") && !CODE.test(file) && !file.startsWith("apps/api/migrations/"))
    users = runtimeReaders(file, ctx);
  if (!users) return false;
  if (users.all) ctx.runAll(users.all);
  else {
    users.tests.forEach((test) => ctx.picked.add(test));
    ctx.notes.push(users.note);
  }
  return true;
}

/**
 * A helper, fixture or setup file of the API tests: everything when the test setup reaches it (every test
 * file runs it) or nothing can be told, else the test files that import it, directly or through other
 * helpers. A fixture that isn't code counts as used by the files that name it.
 */
function testSupportUsers(file, status, ctx) {
  const { testFiles, sourceFiles, read, text, readImports } = ctx;
  if (status === "D") return { all: `${file}: a test helper is gone` };
  let roots = [];
  try {
    roots = setupRoots(read(VITEST_CONFIG));
  } catch {
    roots = [];
  }
  if (!roots.length) return { all: `${file}: the test setup files could not be read` };
  if (roots.includes(file)) return { all: `${file} is part of the test setup and reaches every test` };
  let start = [file];
  if (!CODE.test(file)) {
    const base = posix.basename(file);
    const code = sourceFiles.filter((f) => TEST_SUPPORT.test(f) && CODE.test(f));
    start = [...new Set([...code, ...testFiles])].filter((f) => f !== file && text(f).includes(base));
    if (!start.length) return { all: `${file}: a test fixture no test file names` };
  }
  const by = (ctx.importers ??= importers(sourceFiles, readImports));
  const reached = new Set(start);
  const queue = [...start];
  while (queue.length) {
    for (const user of by[queue.shift()] ?? []) {
      if (!user.startsWith("apps/api/test/") || reached.has(user)) continue;
      reached.add(user);
      queue.push(user);
    }
  }
  const root = roots.find((r) => reached.has(r));
  if (root) return { all: `${file} reaches every test through ${posix.basename(root)}` };
  const tests = [...reached].filter((f) => f.endsWith(".test.ts")).sort();
  if (!tests.length) return { all: `${file}: no test file uses it` };
  return { tests, note: `${file}: a test helper or fixture; the test files that use it (${tests.length})` };
}

/** A file the API reads at run time: the tests of the source files that name it (the tests naming it come anyway). */
function runtimeReaders(file, { sourceFiles, text, touching, naming }) {
  const readers = apiReaders(file, sourceFiles, text);
  if (!readers.length && !naming(file).length)
    return { all: `${file} may be read by the API at run time, and no code names it` };
  return {
    tests: [...new Set(readers.flatMap((r) => touching(r)))].sort(),
    note: `${file}: read at run time; the tests of the ${readers.length} source files that name it`,
  };
}

/**
 * The API's source files that name a file it reads at run time: by its name for a file under src/, by its
 * folder under apps/api for one elsewhere (agent-skills/…/SKILL.md is read through its folder).
 */
export function apiReaders(file, sourceFiles, text) {
  const rel = file.slice("apps/api/".length);
  const key = rel.startsWith("src/") || !rel.includes("/") ? posix.basename(rel) : rel.split("/")[0];
  return sourceFiles.filter(
    (f) => /^apps\/api\/(src|scripts)\//.test(f) && f !== file && safeText(text, f).includes(key),
  );
}

function safeText(text, file) {
  try {
    return text(file);
  } catch {
    return "";
  }
}

// ------------------------------------------------------------------------------------- who imports whom

const IMPORT =
  /(?:^|[\s;])(?:import|export)\s*(?:[^'"`;]*?\sfrom\s*)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

/** Who imports whom among the repository's own source files (relative imports and the workspace packages). */
export function importers(files, read = (f) => readFileSync(join(root, f), "utf8"), packages = workspacePackages()) {
  const known = new Set(files);
  const resolveSpec = (from, spec) => {
    if (packages[spec]) return packages[spec];
    if (!spec.startsWith(".")) return null;
    const base = posix.normalize(posix.join(posix.dirname(from), spec));
    for (const c of [
      base,
      base.replace(/\.(m?js)$/, ".ts"),
      base.replace(/\.js$/, ".tsx"),
      `${base}.ts`,
      `${base}/index.ts`,
    ])
      if (known.has(c)) return c;
    return null;
  };
  const by = {};
  for (const file of files) {
    let text;
    try {
      text = read(file);
    } catch {
      continue;
    }
    for (const m of text.matchAll(IMPORT)) {
      const target = resolveSpec(file, m[1] ?? m[2]);
      if (target && target !== file) (by[target] ??= new Set()).add(file);
    }
  }
  return by;
}

function workspacePackages() {
  const out = {};
  for (const dir of ["packages", "connectors"]) {
    if (!existsSync(join(root, dir))) continue;
    for (const name of readdirSync(join(root, dir))) {
      const pkgFile = join(root, dir, name, "package.json");
      if (!existsSync(pkgFile)) continue;
      const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
      const entry = typeof pkg.exports === "object" ? pkg.exports["."] : pkg.main;
      if (pkg.name && typeof entry === "string") out[pkg.name] = posix.join(dir, name, entry.replace(/^\.\//, ""));
    }
  }
  return out;
}
