import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript in the repository's scripts folder, without type declarations
import { decide, REPO_FILE_TESTS, SOURCE_READS } from "../../../scripts/ci-changes.mjs";

// A pull request that changes only the web app, the docs or the deploy scripts skips the API suite
// and runs REPO_FILE_TESTS instead (ADR 0323). That holds only while every API test and source
// file that reads such files is named there; this test finds them.
const api = fileURLToPath(new URL("..", import.meta.url));
const tests = REPO_FILE_TESTS as string[];
const sources = SOURCE_READS as Record<string, string>;

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|mts|js|mjs)$/.test(name) ? [path] : [];
  });

/** The paths outside apps/api a file names by a relative literal: from its own folder (imports, new URL) or from apps/api (resolve, the working directory of the tests and the server). */
function outside(file: string): string[] {
  const found = new Set<string>();
  for (const match of readFileSync(file, "utf8").matchAll(/(["'`])((?:\.\.\/)+[^"'`\s${}]*)\1/g)) {
    const path = match[2] ?? "";
    for (const target of [resolve(dirname(file), path), resolve(api, path)]) {
      const rel = relative(api, target);
      if ((rel === ".." || rel.startsWith(".." + sep)) && existsSync(target))
        found.add(relative(resolve(api, "../.."), target).replace(/\\/g, "/"));
    }
  }
  return [...found];
}

const rel = (file: string) => relative(api, file).replace(/\\/g, "/");

describe("what CI runs when the API suite is skipped", () => {
  it("names every test that reads files outside apps/api", () => {
    const missing = files(join(api, "test"))
      .filter((file) => outside(file).length > 0)
      .map(rel)
      .filter((file) => !tests.includes(file))
      .map((file) => `${file} reads ${outside(join(api, file)).join(", ")}`);
    // A helper (not a .test.ts) that reads outside would reach every test using it: keep it out.
    expect(missing).toEqual([]);
  });

  it("names every source file that reads files outside apps/api, with a test that covers it", () => {
    const reading = files(join(api, "src"))
      .filter((file) => outside(file).length > 0)
      .map(rel);
    expect(
      reading
        .filter((file) => !(file in sources))
        .map((file) => `${file} reads ${outside(join(api, file)).join(", ")}`),
    ).toEqual([]);
    for (const test of Object.values(sources)) expect(tests).toContain(test);
  });

  it("lists only tests that exist", () => {
    expect(tests.filter((file) => !existsSync(join(api, file)))).toEqual([]);
  });

  it("skips the API suite only for the web app, the docs and the deploy scripts", () => {
    expect(
      decide([
        "apps/web/app/page.tsx",
        "docs/deploy.md",
        "apps/docs/astro.config.mjs",
        "deploy/update.sh",
        "install.sh",
        "README.md",
      ]).api,
    ).toBe(false);
    for (const file of [
      "apps/api/src/app.ts",
      "packages/contracts/src/index.ts",
      "connectors/s3/src/index.ts",
      "pnpm-lock.yaml",
      "package.json",
      ".gitea/workflows/ci.yml",
      "infra/git/hooks/pre-receive",
      "scripts/adr-index.mjs",
      ".nvmrc",
      "apps/connector-host/src/main.ts",
      "something/new.txt",
    ]) {
      expect(decide(["apps/web/app/page.tsx", file])).toMatchObject({ api: true, reason: `${file} can reach the API` });
    }
    expect(decide([]).api).toBe(true);
  });
});
