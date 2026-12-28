#!/usr/bin/env node
// No silently swallowed errors in the portal API (ADR 0667). A `.catch` whose handler drops
// the error and only gives back a literal (`.catch(() => {})`, `() => null`, `() => undefined`, `() => false`,
// `() => []`, `() => ({})`, …) and an empty `catch {}` leave no trace when something fails. Such a place uses the
// handlers of apps/api/src/logging/ignored.ts (warnIgnored / debugIgnored: a line with a stable code and the
// reason), or handles the failure: logs it at error, passes it on or notes it on its job.
//
//   node scripts/swallow-check.mjs            check (part of `pnpm lint`, so CI runs it)
//
// A rare place that is right as it is says why, on its line or the one above:
//   // swallow-ok: <why nothing needs to be said>      (or /* swallow-ok: … */ inside a string of browser code)
// e.g. a promise that is awaited elsewhere and is only marked as handled here. oxlint's eslint/no-empty is an error
// in apps/api/src as well (.oxlintrc.json); this check also sees an empty catch with only whitespace in a string of
// code. There is no baseline: the places from before the check were all reviewed when it was introduced.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A handler that ignores its error (no parameter, or one named `_…`) and gives back a literal or nothing. */
const LITERAL = String.raw`(?:\{\s*\}|undefined|null|true|false|void 0|-?\d+|""|''|\x60\x60|\[\s*\]|\(\s*\{\s*\}\s*\))`;
const HANDLER = String.raw`(?:async\s*)?\(\s*(?:_\w*\s*(?::\s*[\w.]+)?)?\s*\)\s*=>\s*${LITERAL}\s*,?\s*\)`;
const SILENT_CATCH = new RegExp(String.raw`\.catch\(\s*${HANDLER}`, "g");
/** An empty catch block: nothing but whitespace between its braces. */
const EMPTY_BLOCK = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
const MARK = /(?:\/\/|\/\*) swallow-ok: \S/;

/** The places in one file's text that swallow an error unmarked. */
function places(text) {
  const lines = text.split("\n");
  const found = [];
  for (const re of [SILENT_CATCH, EMPTY_BLOCK])
    for (const m of text.matchAll(re)) {
      const line = text.slice(0, m.index).split("\n").length - 1;
      if ([0, 1].some((back) => MARK.test(lines[line - back] ?? ""))) continue;
      found.push(line + 1);
    }
  return found.sort((a, b) => a - b);
}

const inScope = (f) => /^apps\/api\/src\/.+\.ts$/.test(f) && !f.endsWith(".test.ts");

/** Unmarked places per file: { file: [line, …] }. */
function measure() {
  const files = execFileSync("git", ["ls-files", "apps/api/src"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\n")
    .filter(inScope);
  const found = {};
  for (const f of files) {
    const path = join(root, f);
    if (!existsSync(path)) continue;
    const at = places(readFileSync(path, "utf8"));
    if (at.length) found[f] = at;
  }
  return found;
}

const found = Object.entries(measure());
if (found.length) {
  console.error("Swallowed errors in the portal API (ADR 0667): a .catch that drops its error, or an empty catch.");
  console.error("Use warnIgnored/debugIgnored (apps/api/src/logging/ignored.ts) with a reason, or handle the failure;");
  console.error("a place that is right as it is gets `// swallow-ok: <why>` on its line or the one above.");
  for (const [f, at] of found) console.error(`  ${f}: line ${at.join(", ")}`);
  process.exit(1);
}
console.log("swallow check passed");
