#!/usr/bin/env node
// Run after a production install (portal ADR 0427): every production dependency of the given packages is
// loaded once, so a native module built for another system (another glibc, a missing shared library) fails
// there, not in the running service. Errors that only mean "this is a browser library" or "needs settings"
// are fine. The portal runs it from scripts/deliver.mjs when it builds a release; the console and the site
// keep an exact copy as deploy/load-check.mjs, which their deploy/update.sh runs in a new release before the
// switch (the copy guard, portal ADR 0568).
//
//   node scripts/release/load-check.mjs apps/api apps/web …   (the portal)
//   node deploy/load-check.mjs apps/api apps/web …            (the console and the site, in the release's folder)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const NATIVE =
  /ERR_DLOPEN_FAILED|GLIBC|GLIBCXX|invalid ELF|cannot open shared object|wrong ELF class|Exec format error|was compiled against a different Node\.js version/i;

let failed = 0;
let checked = 0;
for (const dir of process.argv.slice(2)) {
  const pkgDir = resolve(dir);
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const require = createRequire(join(pkgDir, "package.json"));
  for (const name of Object.keys(pkg.dependencies ?? {})) {
    checked++;
    let entry;
    try {
      entry = require.resolve(name);
    } catch {
      // ESM only, or no main entry (assets, types): import by name below.
    }
    try {
      await import(entry ? pathToFileURL(entry).href : name);
    } catch (err) {
      const text = `${err?.code ?? ""} ${err?.message ?? err}`;
      if (NATIVE.test(text)) {
        failed++;
        console.error(`!! ${dir}: ${name} does not load on this system: ${text.split("\n")[0]}`);
      }
    }
  }
}
console.log(
  `load check: ${checked} production dependencies of ${process.argv.length - 2} packages, ${failed} native failures`,
);
process.exit(failed ? 1 : 0);
