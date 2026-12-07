// Takes the snapshot of the other repositories' docs the site shows (src/repo-docs.mjs): the admin
// console's pages of the handbook "Run a server", its platform handbook with its pictures (the handbook
// "Administer the server") and the lab node's README. Like the console's snapshot of this portal's schema
// (its db/core-schema.sql), it is made, never written by hand, and committed with the commits it came from:
//
//   node apps/docs/scripts/sync-console-docs.mjs <console checkout> <lab node checkout> [ref]
//
// It reads the files of `ref` where a checkout has it, else of gitea/main, else origin/main, from Git, not the working tree, so
// any branch the checkouts are on gives the same snapshot. Run it whenever the console's handbook or
// those guides change.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONSOLE_HANDBOOK, REPO_DOCS } from "../src/repo-docs.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../snapshots");
const [consoleDir, labNodeDir, askedRef] = process.argv.slice(2);
if (!consoleDir || !labNodeDir) {
  console.error("usage: sync-console-docs.mjs <console checkout> <lab node checkout> [ref]");
  process.exit(2);
}

const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { maxBuffer: 64 * 1024 * 1024 });
function refOf(dir) {
  for (const ref of [...(askedRef ? [askedRef] : []), "gitea/main", "origin/main"]) {
    try {
      return { ref, commit: git(dir, "rev-parse", "--verify", `${ref}^{commit}`).toString().trim() };
    } catch {
      /* the next one */
    }
  }
  throw new Error(`${dir}: no ${askedRef ? `${askedRef}, ` : ""}gitea/main or origin/main`);
}

const sources = { console: consoleDir, "lab-node": labNodeDir };
const taken = {};
rmSync(out, { recursive: true, force: true });
for (const [from, dir] of Object.entries(sources)) {
  const { ref, commit } = refOf(dir);
  const files = REPO_DOCS.filter((d) => d.from === from).map((d) => d.file);
  if (from === "console")
    files.push(
      ...git(dir, "ls-tree", "-r", "--name-only", commit, `${CONSOLE_HANDBOOK}/`)
        .toString()
        .split("\n")
        .filter((f) => /\.(md|jpg|png)$/.test(f)),
    );
  for (const file of files) {
    const target = resolve(out, from, file);
    mkdirSync(dirname(target), { recursive: true });
    const body = git(dir, "show", `${commit}:${file}`);
    // Text with LF only, whatever the checkout's settings; pictures as they are.
    writeFileSync(target, file.endsWith(".md") ? body.toString("utf8").replace(/\r\n/g, "\n") : body);
  }
  taken[from] = { ref, commit, files: files.length };
}
writeFileSync(resolve(out, "SOURCE.json"), `${JSON.stringify(taken, null, 2)}\n`);
console.log(
  Object.entries(taken)
    .map(([k, v]) => `${k}: ${v.files} files from ${v.commit.slice(0, 10)}`)
    .join("; "),
);
