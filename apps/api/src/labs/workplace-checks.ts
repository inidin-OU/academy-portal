import type { LabCheckResult } from "@academy/contracts";
import type { ExecResult } from "./session-host.js";

/**
 * The workplace lab's scenario checks and manual events, read in a running session (ADR 0554), through the
 * session's exec like the other test adapters (ADR 0190). The commands and their JSON are the workplace app's
 * (W3's contract of 03.12.2026): `workplace checks --json [key …]`, `workplace events --json` and
 * `workplace event --json <name>`; exit code 2 when the app can't run (stderr says why). Unknown fields are
 * left alone. Only these fixed commands ever reach the session, as argument arrays with no shell in between
 * (ADR 0558), and with names checked first.
 */

type Exec = (argv: readonly string[], timeoutMs: number) => Promise<ExecResult>;

const TIMEOUT_MS = 60_000;
/**
 * A check's or event's name (the scenario's key pattern). Names reach the app as arguments of their own, never
 * through a shell (ADR 0558); the pattern stays as a second line.
 */
export const WORKPLACE_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export interface WorkplaceCheck {
  key: string;
  title: string;
  passed: boolean;
  message: string;
}
export interface WorkplaceEvent {
  name: string;
  title: string;
  manual: boolean;
  fired: boolean;
}

/** Why a command could not run: the app's own words on stderr, else its output, shortened. */
const reasonOf = (r: ExecResult) =>
  (r.timedOut ? "the workplace app did not answer in time" : (r.stderr || r.stdout).trim().slice(0, 300)) ||
  `the workplace app could not run (exit ${r.exitCode ?? "?"})`;

/** The command's JSON: its last line that is one. */
function lastJson(stdout: string): Record<string, unknown> | null {
  for (const line of stdout.trim().split("\n").reverse()) {
    try {
      const v = JSON.parse(line) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // Not this line.
    }
  }
  return null;
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");

/** The scenario's checks, all or the named ones. */
export async function workplaceChecks(
  exec: Exec,
  keys: readonly string[] = [],
): Promise<{ ok: true; scenario: string; checks: WorkplaceCheck[] } | { ok: false; reason: string }> {
  const bad = keys.find((k) => !WORKPLACE_NAME.test(k));
  if (bad) return { ok: false, reason: `not a check name: ${bad.slice(0, 60)}` };
  const r = await exec(["workplace", "checks", "--json", ...keys], TIMEOUT_MS);
  const out = r.exitCode === 0 && !r.timedOut ? lastJson(r.stdout) : null;
  if (!out || !Array.isArray(out.checks)) return { ok: false, reason: reasonOf(r) };
  const checks = (out.checks as Record<string, unknown>[])
    .filter((c) => c && typeof c === "object" && typeof c.key === "string")
    .map((c) => ({
      key: str(c.key, 80),
      title: str(c.title, 200) || str(c.key, 80),
      passed: c.passed === true,
      message: str(c.message),
    }));
  return { ok: true, scenario: str(out.scenario, 200), checks };
}

/**
 * A milestone test with the workplace adapter: the named checks pass (else all), and at least `minPassed`.
 * `onChecks` gets what was read, for the check history (ADR 0557).
 */
export async function workplaceTest(
  exec: Exec,
  expect: { passed?: string[]; minPassed?: number },
  onChecks?: (got: Awaited<ReturnType<typeof workplaceChecks>>) => void,
): Promise<Omit<LabCheckResult, "key" | "title" | "adapter">> {
  const got = await workplaceChecks(exec, expect.passed ?? []);
  // What was read, for the learner's check history (ADR 0557).
  onChecks?.(got);
  if (!got.ok) return { passed: false, detail: got.reason, output: "" };
  const output = got.checks
    .map((c) => `${c.passed ? "✓" : "✗"} ${c.title}${c.message ? `: ${c.message}` : ""}`)
    .join("\n")
    .slice(0, 4000);
  const failing = got.checks.filter((c) => !c.passed);
  const passing = got.checks.length - failing.length;
  if (!got.checks.length) return { passed: false, detail: "the scenario has no checks", output };
  if (expect.minPassed !== undefined && passing < expect.minPassed)
    return { passed: false, detail: `${passing} of at least ${expect.minPassed} checks pass`, output };
  // Without a count, all of them (the named ones, when named) pass.
  if (expect.minPassed === undefined && failing.length)
    return {
      passed: false,
      detail: `not passing: ${failing
        .slice(0, 5)
        .map((c) => c.title)
        .join(", ")}`,
      output,
    };
  return { passed: true, detail: null, output };
}

/** The scenario's events, for the class's button: its manual ones and whether they fired. */
export async function workplaceEvents(
  exec: Exec,
): Promise<{ ok: true; scenario: string; events: WorkplaceEvent[] } | { ok: false; reason: string }> {
  const r = await exec(["workplace", "events", "--json"], TIMEOUT_MS);
  const out = r.exitCode === 0 && !r.timedOut ? lastJson(r.stdout) : null;
  if (!out || !Array.isArray(out.events)) return { ok: false, reason: reasonOf(r) };
  const events = (out.events as Record<string, unknown>[])
    .filter((e) => e && typeof e === "object" && typeof e.name === "string" && WORKPLACE_NAME.test(e.name))
    .map((e) => ({
      name: e.name as string,
      title: str(e.title, 200) || (e.name as string),
      manual: e.manual === true,
      fired: e.fired === true,
    }));
  return { ok: true, scenario: str(out.scenario, 200), events };
}

/**
 * Fires a manual event in the session: only a name that this very session's scenario lists as a manual event,
 * compared exactly (never a free string), and through the pattern on top; it goes in as an argument of its own.
 */
export async function fireWorkplaceEvent(exec: Exec, name: string): Promise<{ ok: boolean; reason: string | null }> {
  if (!WORKPLACE_NAME.test(name)) return { ok: false, reason: "not an event name" };
  const listed = await workplaceEvents(exec);
  if (!listed.ok) return { ok: false, reason: listed.reason };
  if (!listed.events.some((e) => e.manual && e.name === name))
    return { ok: false, reason: "this session's scenario has no such manual event" };
  const r = await exec(["workplace", "event", "--json", name], TIMEOUT_MS);
  const out = lastJson(r.stdout);
  if (r.exitCode === 0 && out?.ok === true) return { ok: true, reason: null };
  return { ok: false, reason: str(out?.error, 300) || reasonOf(r) };
}
