#!/usr/bin/env node
// Line endings in the repository (.gitattributes: `* text=auto eol=lf`, portal ADR 0537). A file stored with CRLF shows
// every line as changed when someone later saves it with LF, and branches that touch it collide; a
// script with CRLF breaks under sh. Git stores text with LF since the rule above, so this check only
// fails for a file committed before it, or one a rule keeps byte for byte without saying so.
//
//   node scripts/eol-check.mjs     check (part of `pnpm lint`, so CI runs it)
//
// It reads what Git stores (the index), not the working tree: a Windows checkout may show CRLF.
// Files with `-text` (kept byte for byte: patches, PDFs) are not counted.
// Fix: `git add --renormalize <file>` and commit.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The files `git ls-files --eol` lists with CRLF or mixed endings in the index, unless kept as they are. */
function crlfFiles(listing) {
  const found = [];
  for (const line of listing.split("\n")) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const [index, , attr] = line.slice(0, tab).trim().split(/\s+/);
    if ((index === "i/crlf" || index === "i/mixed") && !/(^|\s|\/)-text\b/.test(attr ?? ""))
      found.push(line.slice(tab + 1));
  }
  return found;
}

const listing = execFileSync("git", ["ls-files", "--eol"], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
const found = crlfFiles(listing);
if (found.length) {
  console.error(`eol check: ${found.length} file(s) stored with CRLF (run \`git add --renormalize\` on them):`);
  for (const f of found) console.error(`  ${f}`);
  process.exit(1);
}
console.log("eol check passed: every text file is stored with LF");
