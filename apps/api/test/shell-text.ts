// The deploy scripts as the tests read them: install.sh and deploy/update.sh source their parts from deploy/install/
// and deploy/update/ (split 05.12.2026, each part a slice of the script in its order). A test that reads a script as
// text, or writes its functions into a folder of its own to run them, reads it here with every part written in place
// of the two lines that source it: the same text as before the split, comments of the parts aside. The repository's
// root comes from the test (which ci-changes.mjs names, as it reads outside apps/api), never from here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** A part's shellcheck directive and the line after it that sources the part (from the script's own folder). */
const PART = /^# shellcheck source=(deploy\/(?:install|update)\/[a-z0-9-]+\.sh)\n(\. "[^\n]*")\n/gm;

/**
 * A shell script of the repository at `root` (a folder or a file: URL ending in "/"; `file` relative to it) as one
 * text with LF line ends, each part it sources from deploy/install/ or deploy/update/ inlined. A script without
 * parts comes back as it is.
 */
export function shellText(root: string | URL, file: string): string {
  const read = (rel: string) =>
    readFileSync(typeof root === "string" ? join(root, rel) : new URL(rel, root), "utf8").replace(/\r\n/g, "\n");
  const text = read(file).replace(PART, (_lines, part: string, source: string) => {
    // The directive must name the file the line sources: deploy/update/x.sh from deploy/, deploy/install/x.sh from the root.
    if (!source.endsWith(`/${file.startsWith("deploy/") ? part.slice("deploy/".length) : part}"`))
      throw new Error(`${file}: "${source}" doesn't source ${part}`);
    return read(part);
  });
  // A part sourced without its directive right above would stay out, and a test would then check a script without it.
  const left = /^\. "[^\n]*\/(?:install|update)\/[a-z0-9-]+\.sh"$/m.exec(text);
  if (left) throw new Error(`${file}: "${left[0]}" has no "# shellcheck source=" line right above it`);
  return text;
}

/**
 * A line for a bash test script that sources deploy/ui.sh of the repository at `root` (a folder or a file: URL ending
 * in "/"): the status lines (log, ok, warn, err, fail, ui_on_exit; ADR 0626) the scripts' functions call. Stand-ins the
 * test defines after it take their place.
 */
export function uiSource(root: string | URL): string {
  const file = typeof root === "string" ? join(root, "deploy/ui.sh") : fileURLToPath(new URL("deploy/ui.sh", root));
  return `. '${file.replace(/\\/g, "/")}'`;
}
