/**
 * Removes what the translation run keeps for texts the English catalogs no longer have (ADR 0240):
 * entries of translation/lock.json and translation/overrides/<locale>.json whose key is gone from English.
 * The run itself only adds and updates them, so a removed or renamed English key stays behind in both.
 *
 *   pnpm i18n:prune [--check]
 *
 * Nothing else changes: a key English still has keeps its hash and its override, also when the hash is old
 * (the next run sends that text again). --check only lists what would go and fails when there is any.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
  flatten,
  load,
  namespaces,
  readJson,
  TRANSLATION,
  writeLock,
  writeOverrides,
  type Lock,
  type Overrides,
} from "./catalog.js";

/** Every English key as the lock names it: `<namespace>.<path>`. */
async function englishKeys(): Promise<Set<string>> {
  const keys = new Set<string>();
  for (const ns of namespaces()) {
    const tree = await load("en", ns.file);
    if (tree) for (const path of flatten(tree).keys()) keys.add(`${ns.key}.${path}`);
  }
  return keys;
}

/** The object without the keys English no longer has, in the order it had, and the keys taken out. */
function withoutOrphans<T>(entries: Record<string, T>, english: Set<string>): [Record<string, T>, string[]] {
  const gone = Object.keys(entries).filter((k) => !english.has(k));
  return [Object.fromEntries(Object.entries(entries).filter(([k]) => english.has(k))), gone];
}

const some = (keys: string[]) => `${keys.slice(0, 3).join(", ")}${keys.length > 3 ? ", …" : ""}`;

async function main() {
  const check = process.argv.includes("--check");
  const english = await englishKeys();
  const lockPath = join(TRANSLATION, "lock.json");
  const lock = readJson<Lock>(lockPath, {});
  let found = 0;
  let lockChanged = false;
  for (const [locale, entries] of Object.entries(lock)) {
    const [kept, gone] = withoutOrphans(entries, english);
    if (!gone.length) continue;
    found += gone.length;
    lockChanged = true;
    lock[locale] = kept;
    console.log(`lock ${locale}: ${gone.length} gone from English (${some(gone)})`);
  }
  if (lockChanged && !check) writeLock(lockPath, lock);

  const dir = join(TRANSLATION, "overrides");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const path = join(dir, file);
    const [kept, gone] = withoutOrphans(readJson<Overrides>(path, {}), english);
    if (!gone.length) continue;
    found += gone.length;
    console.log(`overrides ${file}: ${gone.length} gone from English (${some(gone)})`);
    if (!check) writeOverrides(path, kept);
  }

  if (!found) console.log("lock and overrides name only texts English has");
  else if (check) {
    console.error(`${found} entries name texts English no longer has: pnpm i18n:prune removes them`);
    process.exitCode = 1;
  } else console.log(`${found} entries removed`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
