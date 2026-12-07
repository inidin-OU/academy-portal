#!/usr/bin/env node
// Calendar boundaries that name no zone (portal ADR 0535): code that cuts a day, a week, a month or a year in
// whatever zone the process or the database session happens to count in. The platform sets both to its own zone,
// but which zone a boundary means depends on who initiates it: the platform (operation), a customer (customer)
// or the company behind the platform (company). Such places use src/time/ or name their zone in SQL.
//
//   node scripts/zone-check.mjs            check (part of `pnpm lint`, so CI runs it)
//   node scripts/zone-check.mjs --update   write what is fewer now into the baseline
//
// It reads the API's and the relay's source (apps/api/src, apps/relay/src; src/time/ is the module itself) and the
// portal web's (apps/web/src, addendum Z6: times are shown in the viewer's zone through useI18n and lib/time-zone.ts,
// the two places that format them) for:
//   current_date, now()::date, a date_trunc with two arguments, toISOString().slice(0, 7|10) as a period,
//   the local Date getters and setters (getFullYear, getMonth, getDate, getDay, getHours, set…), new Date(y, m, …)
//   toLocale*String and Intl.DateTimeFormat without a timeZone (a number's toLocaleString is no place), and
//   getTimezoneOffset (the browser's zone, not the viewer's).
// A file with more places than zone-baseline.json allows fails; a new file is allowed none. A place that is right
// on purpose names its stage and why, on its line or one of the three above:
//   // zone: operation|customer|company|utc|viewer – <why> (in code; viewer: the web, the browser's zone on purpose)
//   -- zone: operation|customer|company|utc – <why>        (inside SQL)
// --update only lowers numbers and drops files that are clean now; raising one is a person's decision in the PR.
// A change that fixes places leaves the baseline alone: the nightly baseline pull request runs --update for all.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const baselinePath = join(root, "zone-baseline.json");

/** `// zone: <stage> – <why>` in code, `-- zone: <stage> – <why>` inside SQL. */
const MARK = /(?:\/\/|--) zone: (?:operation|customer|company|utc|viewer)\b\s*[–-]\s*\S/;
/** A toLocaleString of a number (a currency, digits after the point, a count): no time, no zone. */
const NUMBER =
  /\.toLocaleString\([^)]*(?:currency|FractionDigits)|\b(?:length|size|count|chars|tokens|done|total|value)\.toLocaleString\(/;
const SIMPLE = [
  /\bcurrent_date\b/i,
  /\bnow\(\)::date\b/i,
  /\.toISOString\(\)\.slice\(0, ?(?:7|10)\)/,
  /\.(?:get|set)(?:FullYear|Month|Date|Day|Hours|Minutes)\(/,
  /\.getTimezoneOffset\(/,
];

/** The arguments from `from` to the closing parenthesis, split at top-level commas; null when the call goes on. */
function argsFrom(line, from) {
  let depth = 0;
  let quote = null;
  const args = [""];
  for (let i = from; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote && line[i - 1] !== "\\") quote = null;
    } else if (c === "'" || c === '"' || c === "`") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && depth-- === 0) return args.map((a) => a.trim()).filter((a, n) => a || n);
    else if (c === "," && depth === 0) {
      args.push("");
      continue;
    }
    args[args.length - 1] += c;
  }
  return null;
}

/** The arguments of each call of `name(` on a line (null for one that goes on to the next line). */
function calls(line, name) {
  const out = [];
  for (let at = line.indexOf(name); at >= 0; at = line.indexOf(name, at + name.length)) {
    if (at > 0 && /[\w.$]/.test(line[at - 1]) && !name.startsWith("new ")) continue;
    out.push(argsFrom(line, at + name.length));
  }
  return out;
}

/** The places on one line (without looking at marks). */
export function placesOn(line) {
  let n = SIMPLE.filter((re) => re.test(line)).length;
  for (const args of calls(line, "date_trunc(")) if (args && args.length === 2) n++;
  for (const args of calls(line, "new Date(")) if (args && args.length >= 2) n++;
  if (/\.toLocale(?:Date|Time)?String\(/.test(line) && !/timeZone/.test(line) && !NUMBER.test(line)) n++;
  if (/\bIntl\.DateTimeFormat\([^)]/.test(line) && !/timeZone/.test(line)) n++;
  return n;
}

/** The unmarked places of a source text. */
export function zonePlaces(text) {
  const lines = text.split("\n");
  let n = 0;
  lines.forEach((line, i) => {
    const found = placesOn(line);
    if (!found) return;
    if ([0, 1, 2, 3].some((back) => MARK.test(lines[i - back] ?? ""))) return;
    // A toLocale*String or an Intl.DateTimeFormat whose options (with a timeZone) follow on the next lines.
    if (/\.toLocale(?:Date|Time)?String\(/.test(line) && /timeZone/.test(lines.slice(i + 1, i + 4).join(" "))) return;
    if (/\bIntl\.DateTimeFormat\(/.test(line) && /timeZone/.test(lines.slice(i + 1, i + 7).join(" "))) return;
    n += found;
  });
  return n;
}

const SOURCE = /^apps\/(?:(?:api|relay)\/src\/.+\.ts|web\/src\/.+\.tsx?)$/;
const EXCLUDED = /^apps\/(?:api\/src\/time\/|web\/src\/lib\/(?:time-zone\.ts|i18n\/index\.tsx))/;

/** Places per source file: { file: count }. */
export function measure() {
  const files = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n")
    .filter((f) => SOURCE.test(f) && !EXCLUDED.test(f) && !/\.test\.tsx?$/.test(f));
  const found = {};
  for (const f of files) {
    const path = join(root, f);
    if (!existsSync(path)) continue;
    const n = zonePlaces(readFileSync(path, "utf8"));
    if (n) found[f] = n;
  }
  return found;
}

function main(argv) {
  const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : {};
  const found = measure();
  if (argv.includes("--update")) {
    const next = {};
    for (const [f, allowed] of Object.entries(baseline)) {
      const now = found[f] ?? 0;
      if (now > 0) next[f] = Math.min(allowed, now);
    }
    writeFileSync(baselinePath, JSON.stringify(next, null, 2) + "\n");
    console.log(`zone baseline: ${Object.keys(next).length} files`);
    return 0;
  }
  const over = Object.entries(found).filter(([f, n]) => n > (baseline[f] ?? 0));
  if (over.length) {
    console.error("Calendar boundaries without a zone (ADR 0535): use src/time/ (periodOf, localDay, endOfLocalDay,");
    console.error("the SQL of time/sql.ts), or name the stage: `// zone: operation|customer|company|utc – <why>`.");
    for (const [f, n] of over) console.error(`  ${f}: ${n} place(s), ${baseline[f] ?? 0} allowed`);
    return 1;
  }
  const fewer = Object.entries(baseline).filter(([f, n]) => (found[f] ?? 0) < n).length;
  console.log(
    `zone check passed${fewer ? `; ${fewer} listed files have fewer places now: the nightly baseline pull request lowers them` : ""}`,
  );
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]))
  process.exit(main(process.argv.slice(2)));
