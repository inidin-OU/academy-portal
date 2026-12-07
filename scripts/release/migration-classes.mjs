#!/usr/bin/env node
// Which class each migration has, and whether every new one says it (ADR 0427 in the portal's
// repository). The same file is in the portal, the console and the website; deploy/release.json
// says where each one keeps its migrations and from which number on the class is required.
//
//   -- deploy: expand     the code that runs now keeps working on the schema this leaves
//                         (new tables, nullable columns or ones with a default, new indexes,
//                         functions, policies, data added): it may run at any time, and a
//                         deploy that fails goes back to the old code only
//   -- deploy: contract   the code that runs now may break (drop, rename, a new not null, a type,
//                         deleted data, narrower rights): only during a locked maintenance window,
//                         and a deploy that fails also puts the database back
//
// A migration with "-- backup before: <table> …" (ADR 0233) deletes data, so it is contract.
//
//   node scripts/release/migration-classes.mjs           every migration and its class, as JSON
//   node scripts/release/migration-classes.mjs --check   exit 1 if a migration lacks its class
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Accepted release classifications for migrations introduced by a change. */
export const CLASSES = ["expand", "contract"];
const HEAD_LINES = 40;

/** Every migration file of a folder in the order they run, with what its first lines say. */
export function readMigrations(dir) {
  return readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort()
    .map((file) => {
      const head = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n").split("\n").slice(0, HEAD_LINES);
      const cls = head.map((l) => /^--\s*deploy:\s*(\S+)/.exec(l)).find(Boolean);
      const backup = head.map((l) => /^--\s*backup before:\s*(.+)$/.exec(l)).find(Boolean);
      return {
        file,
        number: Number(file.slice(0, file.indexOf("_"))),
        deployClass: cls ? cls[1] : null,
        backupBefore: backup ? backup[1].trim().split(/\s+/) : [],
      };
    });
}

/** What is wrong with a list from readMigrations: one line per problem, empty when all is well. */
export function problems(list, classesFrom) {
  const out = [];
  for (const m of list) {
    if (m.deployClass !== null && !CLASSES.includes(m.deployClass)) {
      out.push(`${m.file}: "-- deploy: ${m.deployClass}" is neither expand nor contract`);
    } else if (m.deployClass === null && m.number >= classesFrom) {
      out.push(
        `${m.file}: says neither "-- deploy: expand" nor "-- deploy: contract" in its first ${HEAD_LINES} lines (ADR 0427)`,
      );
    }
    if (m.backupBefore.length > 0 && m.deployClass === "expand") {
      out.push(`${m.file}: deletes data ("-- backup before:"), so it is contract, not expand`);
    }
  }
  return out;
}

/** A migration that says no class: contract when it deletes data, else unknown (older ones). */
export function effectiveClass(m) {
  if (m.deployClass) return m.deployClass;
  return m.backupBefore.length > 0 ? "contract" : "unclassified";
}

/** Locate the repository relative to the release helper's own module. */
export const repoRoot = () => resolve(fileURLToPath(new URL("../..", import.meta.url)));
/** Read the deployment configuration that defines the migration and release paths. */
export const releaseConfig = (root = repoRoot()) => JSON.parse(readFileSync(join(root, "deploy/release.json"), "utf8"));

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = repoRoot();
  const { migrations } = releaseConfig(root);
  const list = readMigrations(join(root, migrations.dir));
  if (process.argv.includes("--check")) {
    const found = problems(list, migrations.classesFrom);
    for (const p of found) console.error(p);
    process.exit(found.length ? 1 : 0);
  }
  console.log(
    JSON.stringify(
      list.map((m) => ({ file: m.file, class: effectiveClass(m), backupBefore: m.backupBefore })),
      null,
      2,
    ),
  );
}
