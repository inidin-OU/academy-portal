// The cycle check (scripts/cycle-check.mjs, ADR 0567): oxlint's import/no-cycle as the check configures it
// finds a circle of two modules from both sides, leaves a circle through a type-only import alone, and
// names the import that closes the circle, which is the key in cycle-baseline.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cycleExamples, lintExamples } from "./fixtures/quality-examples.js";
// @ts-expect-error a plain script without types
import { importedModule } from "../../../scripts/cycle-check.mjs";
// @ts-expect-error a plain script without types
import { runOxlint } from "../../../scripts/quality/ratchet.mjs";

/** The repository's root, where oxlint and the checks' scripts are. */
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
/** oxlint from the repository, run on a folder of examples. */
const lint = (config: string, cwd: string) => runOxlint(repoRoot, config, cwd);

/** The configuration of the check itself, without its ignore patterns. */
const cycleConfig = JSON.parse(
  readFileSync(join(repoRoot, ".oxlintrc.cycle.json"), "utf8").replace(/^\s*\/\/.*$/gm, ""),
);
delete cycleConfig.ignorePatterns;
delete cycleConfig.$schema;

describe("the cycle check", () => {
  it("finds a circle of value imports and lets one through a type-only import", () => {
    const found = lintExamples(lint, cycleExamples, cycleConfig);
    for (const e of cycleExamples) expect(found[e.path], e.path).toEqual(e.expect);
  });

  it("names the module the closing import reads", () => {
    const note =
      "These paths form a cycle:\n╭──▶ ./b.js (b.ts)\n│         ⬇ imports\n╰─────────╯ imports the current file";
    expect(importedModule(note)).toBe("./b.js");
    expect(importedModule("")).toBeNull();
  });
});
