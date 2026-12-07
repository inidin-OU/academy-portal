// Narrower choices where scripts/test-impact.mjs ran everything (ADR 0539, step 3). Each answers into select()'s
// ctx (picked, notes, runAll, touching, text, testFiles, sourceFiles, readImports, read).
//
// - A function that runs when the app starts, outside the app's core (app.ts, config.ts and its config-<part>.ts,
//   services.ts, db/): the tests that run the file, the tests that go through every route and the test that starts
//   the app. A start that fails fails in each of them; what it changes beyond that the nightly run of everything sees.
// - A migration that changes what is there: the test files that name a table, view, function or type it
//   touches, and those of the source files that name one; the tests that read migrations come anyway. A
//   migration whose objects can't be read runs everything, as before.

/** A start function outside the core: its file's tests come with the usual rules; these join them. */
export function startChange(file, fn, core, also, { picked, notes, runAll }) {
  if (core) {
    runAll(`${file}: ${fn}() runs when the app starts`);
    return;
  }
  also.forEach((t) => picked.add(t));
  notes.push(`${file}: ${fn}() runs when the app starts; its tests, the tests of every route and the app's start`);
}

const NAME = String.raw`((?:"?\w+"?\.)?"?\w+"?)`;
const OBJECTS = [
  new RegExp(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}`, "g"),
  new RegExp(
    String.raw`\bdrop\s+(?:table|view|materialized\s+view|function|type|trigger\s+\w+\s+on)\s+(?:if\s+exists\s+)?${NAME}`,
    "g",
  ),
  new RegExp(String.raw`\b(?:update|delete\s+from|insert\s+into|truncate(?:\s+table)?)\s+(?:only\s+)?${NAME}`, "g"),
  new RegExp(
    String.raw`\bcreate\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?:\w+\s+)?on\s+(?:only\s+)?${NAME}`,
    "g",
  ),
  new RegExp(
    String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:table|view|materialized\s+view|function|type)\s+(?:if\s+not\s+exists\s+)?${NAME}`,
    "g",
  ),
  new RegExp(
    String.raw`\bcreate\s+(?:or\s+replace\s+)?trigger\s+\w+\s+(?:before|after|instead\s+of)\s+[\w\s,]+?\s+on\s+${NAME}`,
    "g",
  ),
  new RegExp(String.raw`\balter\s+(?:type|view|function)\s+${NAME}`, "g"),
  new RegExp(String.raw`\bcomment\s+on\s+(?:table|column|view)\s+${NAME}`, "g"),
  new RegExp(String.raw`\brename\s+to\s+${NAME}`, "g"),
];
const SKIP = new Set(["public", "platform", "if", "only", "set", "the", "on"]);

/** The tables, views, functions and types a migration names (schema and quotes taken off). */
export function migrationObjects(sql) {
  const text = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .toLowerCase();
  const names = new Set();
  for (const re of OBJECTS)
    for (const m of text.matchAll(re)) {
      const name = m[1].replace(/"/g, "").split(".").pop();
      if (name.length > 2 && !SKIP.has(name)) names.add(name);
    }
  return [...names].sort();
}

/** A migration: adding ones as before, changing ones by the objects they touch. */
export function migrationChange(file, status, additive, ctx) {
  const { read, picked, notes, runAll, testFiles, sourceFiles, text, touching } = ctx;
  const sql = read(file);
  if (status === "A" && additive(sql)) {
    notes.push(`${file}: adds only; tests of the code that uses it are picked by that code`);
    return;
  }
  const names = status === "D" ? [] : migrationObjects(sql);
  if (!names.length) {
    runAll(`${file} changes what is there, and names no table, view, function or type it reads`);
    return;
  }
  const word = new RegExp(String.raw`\b(?:${names.join("|")})\b`);
  testFiles.filter((t) => word.test(text(t))).forEach((t) => picked.add(t));
  for (const f of sourceFiles)
    if (f.startsWith("apps/api/src/") && word.test(text(f))) touching(f).forEach((t) => picked.add(t));
  notes.push(`${file}: changes ${names.join(", ")}; the tests that name them and those of the code that does`);
}
