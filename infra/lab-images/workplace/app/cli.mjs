import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { dump, openDb, restore } from "./db.mjs";
import { t } from "./messages.mjs";
import { TEMPLATES_DIR, listScenarios, loadScenario } from "./scenario.mjs";
import { DATA_DIR, PROJECT_SCENARIOS, Workplace } from "./workplace.mjs";

/*
 * `workplace <command>` (ADR 0549): the lab's service (serve, ready, dump, restore) and the actions
 * behind the lab's buttons (check, reload, next, event, checks). The commands that change a running
 * workplace ask it on 127.0.0.1:8081; `check` needs no running app.
 */

const HELP = `workplace <command>
  serve               start the app (page :8080, tools and MCP :8081)
  ready               exit 0 once the app answers
  check [name]        check the scenarios (all, or one) and show each finding with its line
  reload [name]       back to the scenario's start state (or switch to the scenario name)
  next                switch to the next scenario in scenarios/
  event <name>        fire the scenario's event name now (--json: {"ok":…,"name":…,"title":…})
  event --next        fire the next manual event that hasn't fired yet
  events --json       the scenario's events: name, title, manual, at, on, fired, firedAt
  checks              the scenario's checks: did it happen or not (exit 1 when one failed)
  checks --json [key …]  the same as JSON for the portal (exit 0 when it ran, 2 when it can't)
  status              the scenario, its events and the harness
  dump | restore      the data as JSON on standard output / from standard input
  selftest            check the image's templates (the image's smoke test)`;

const control = async (method, path, body) => {
  const res = await fetch(`http://127.0.0.1:${process.env.WORKPLACE_TOOL_PORT || 8081}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
};

const show = (f) => {
  const base = f.file.startsWith(TEMPLATES_DIR) ? TEMPLATES_DIR : "/workspace";
  return `  ${f.file ? relative(base, f.file).replaceAll("\\", "/") : "?"}:${f.line} ${f.message}`;
};

function printFindings(name, r, lang = "de") {
  if (r.errors.length) {
    console.log(t(lang, "check.failed", { name, count: r.errors.length }));
    r.errors.forEach((e) => console.log(show(e)));
  } else console.log(t(r.scenario?.language ?? lang, "check.ok", { name }));
  r.warnings.forEach((w) => console.log(`${show(w)} (!)`));
  return r.errors.length ? 1 : 0;
}

async function check(name, projectDir = PROJECT_SCENARIOS) {
  const names = name ? [name] : listScenarios(projectDir).map((s) => s.name);
  let failed = 0;
  for (const n of names) failed += printFindings(n, await loadScenario(n, projectDir));
  return failed ? 1 : 0;
}

function printReload(r) {
  if (!r.ok) {
    r.errors.forEach((e) => console.log(show(e)));
    return 1;
  }
  r.warnings?.forEach((w) => console.log(`${show(w)} (!)`));
  console.log("ok");
  return 0;
}

const EVENT_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** --json: one line of JSON on stdout and exit 0, or the reason on stderr and exit 2 (ADR 0553). */
async function asJson(get) {
  try {
    console.log(JSON.stringify(await get()));
    return 0;
  } catch (err) {
    console.error(`workplace: ${err instanceof Error ? err.message : err}`);
    return 2;
  }
}

async function checks(args) {
  const json = args.includes("--json");
  const keys = args.filter((a) => a !== "--json");
  const path = `/control/checks${keys.length ? `?${keys.map((k) => `key=${encodeURIComponent(k)}`).join("&")}` : ""}`;
  if (json) return asJson(() => control("GET", path));
  const report = await control("GET", path);
  for (const c of report.checks) console.log(`${c.passed ? "✓" : "✗"} ${c.title}`);
  return report.checks.every((c) => c.passed) ? 0 : 1;
}

async function events(args) {
  if (args.includes("--json"))
    return asJson(async () => ({ version: 1, ...(await control("GET", "/control/events")) }));
  const { events: list } = await control("GET", "/control/events");
  for (const e of list) console.log(`${e.fired ? "✓" : "·"} ${e.name}${e.manual ? " (manual)" : ""}: ${e.title}`);
  return 0;
}

async function fireEvent(args) {
  const json = args.includes("--json");
  const name = args.find((a) => !a.startsWith("--"));
  if (!args.includes("--next") && !EVENT_NAME.test(name ?? "")) {
    const error = `not an event name: ${name ?? ""}`;
    if (json) console.log(JSON.stringify({ ok: false, error }));
    else console.log(error);
    return 1;
  }
  const r = await control("POST", "/control/event", args.includes("--next") ? { next: true } : { name });
  if (json) console.log(JSON.stringify(r));
  else console.log(r.ok ? `${r.name}: ${r.title}` : r.error);
  return r.ok ? 0 : 1;
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

async function restoreCommand() {
  const db = openDb(join(DATA_DIR, "workplace.db"));
  restore(db, await readStdin());
  db.close();
  await control("POST", "/control/refresh").catch(() => null);
  return 0;
}

/** The image's smoke test: every template loads, and one of them seeds a fresh workplace. */
async function selftest() {
  let failed = await check(undefined, join(TEMPLATES_DIR, "..", "no-project"));
  const first = listScenarios(join(TEMPLATES_DIR, "..", "no-project"))[0];
  const wp = new Workplace({ dbFile: ":memory:", projectDir: join(TEMPLATES_DIR, "..", "no-project") });
  process.env.WORKPLACE_SCENARIO = first?.name ?? "";
  await wp.open();
  if (!wp.scenario) failed = 1;
  return failed;
}

const COMMANDS = {
  serve: async () => {
    const { startServer } = await import("./server.mjs");
    const s = await startServer();
    console.log(`workplace: page on ${s.webPort}, tools on ${s.toolPort}`);
    return null;
  },
  ready: async () => (await control("GET", "/control/status")) && 0,
  check: (args) => check(args[0]),
  reload: async (args) => printReload(await control("POST", "/control/reload", { name: args[0] })),
  next: async () => printReload(await control("POST", "/control/next")),
  event: fireEvent,
  events,
  checks,
  status: async () => console.log(JSON.stringify(await control("GET", "/control/status"), null, 2)) ?? 0,
  dump: () => {
    const db = openDb(join(DATA_DIR, "workplace.db"));
    process.stdout.write(dump(db));
    db.close();
    return 0;
  },
  restore: restoreCommand,
  selftest,
  version: () =>
    console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version) ?? 0,
};

const [command = "help", ...args] = process.argv.slice(2);
const run = COMMANDS[command];
if (!run) {
  console.log(HELP);
  process.exitCode = command === "help" ? 0 : 2;
} else {
  try {
    const code = await run(args);
    if (code !== null) process.exitCode = code;
  } catch (err) {
    console.error(`workplace ${command}: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  }
}
