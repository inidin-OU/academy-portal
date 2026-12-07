#!/usr/bin/env node
// What counts in a course (portal ADR 0559): the main path, and at each choice the ways that count for a person;
// never deep dives. Progress, completion, certificates and required rounds must count that, through the database's
// course_counted_items(course, person) / course_completed_at(course, person), or by keeping to the main path
// (course_modules.branch_point_id is null). A query that joins course_modules and counts or reads completed
// learning without either would count deep dives and ways not taken as if they were required.
//
//   node scripts/course-path-check.mjs     check (part of `pnpm lint`, so CI runs it)
//
// It reads the API's source (apps/api/src, not the migrations, not tests). Around each line that names
// course_modules (six lines before and after) it looks for completed learning ('completed' status or completed_at);
// such a place must name branch_point_id, course_counted_items or course_completed_at there, or say on purpose
// why every lesson is meant, on one of those lines:
//   -- every lesson: <why>        (inside SQL)
//   // every lesson: <why>        (in code)
// There is no baseline: the check started empty and stays so.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dirs = [join(root, "apps/api/src")];
const WINDOW = 6;
const NAMES = /\bcourse_modules\b/;
const COMPLETED = /status\s*=\s*'completed'|\bcompleted_at\b|filter \(where [a-z_.]*status/;
const COUNTED = /\bbranch_point_id\b|\bcourse_counted_items\b|\bcourse_completed_at\b|(?:--|\/\/) every lesson:\s*\S/;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (path.endsWith(".ts") && !path.endsWith(".test.ts")) yield path;
  }
}

/** Places in one file's lines: the 1-based line numbers of course_modules that count completed learning unchecked. */
export function placesIn(lines) {
  const out = [];
  lines.forEach((line, i) => {
    if (!NAMES.test(line)) return;
    const around = lines.slice(Math.max(0, i - WINDOW), i + WINDOW + 1).join("\n");
    if (COMPLETED.test(around) && !COUNTED.test(around)) out.push(i + 1);
  });
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const found = [];
  for (const dir of dirs)
    for (const path of files(dir))
      for (const n of placesIn(readFileSync(path, "utf8").split(/\r?\n/)))
        found.push(`${relative(root, path).replaceAll("\\", "/")}:${n}`);
  if (found.length) {
    console.error(
      "course-path-check: these places count completed learning over course_modules without the main-path rule (ADR 0559).\n" +
        "Use course_counted_items(course, person) / course_completed_at(course, person), keep to branch_point_id is null,\n" +
        "or say why every lesson is meant: `-- every lesson: <why>`.",
    );
    for (const f of found) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log("course-path-check: every count of completed learning keeps to what counts (ADR 0559).");
}
