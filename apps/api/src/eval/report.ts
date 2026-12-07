import type { Outcome } from "./checks.js";
import type { RouteRecord } from "./route.js";
import { CRITICAL, type Critical, type EvalSet, type SetKind } from "./sets.js";
import { reasonText, type SearchState } from "./vectors.js";
import type { Versions } from "./versions.js";

/**
 * The report of a run (ADR 0543): the route and versions it ran with, counts per test class, area
 * and stage, the critical failures on their own line, the minimums per area and whether each held.
 * A holdout run's report holds counts only: no case, no question, no answer, no failure of a case
 * (rule 7: set B stays unseen, so nobody tunes on it).
 */

export interface Tally {
  run: number;
  passed: number;
  failed: number;
  skipped: number;
}

export interface Report {
  set: { kind: SetKind; version: string; sha256: string; cases: number };
  startedAt: string;
  route: RouteRecord | null;
  versions: Versions;
  /** The prompt, output contract and parameters the answers were asked with (ADR 0510), each with how many calls. */
  asked: { prompt: string; schema: string; params: Record<string, unknown>; calls: number }[];
  /** Was a temperature sent? The product sends none: the server's own applies (its value in the route's details). */
  temperature: "not_sent" | "sent";
  /** The mascot whose block went with the answers (ADR 0368), by its name; null: none. */
  mascot: string | null;
  /**
   * How the retrieve stage searched (ADR 0561): hybrid with the fixture's vectors, or full text and why;
   * `drift`: cases whose stored passages had no vector in the fixture.
   */
  search: SearchState & { drift: number };
  totals: Tally;
  critical: Record<Critical, number>;
  byClass: Record<string, Tally>;
  byArea: Record<string, Tally & { minimum: number | null; share: number | null; held: boolean | null }>;
  byStage: Record<string, Tally>;
  /** Cases of stages left out of this run with `--stages`, per stage: not run, and not counted. */
  leftOut: Record<string, number>;
  /** Transformations (META-01, FACT-02): pairs of a case and its variant, and how many passed both. */
  transformations: { pairs: number; bothPassed: number };
  cost: { eur: number; capEur: number | null; stoppedAtCap: boolean; unknown: number };
  tokens: { input: number; output: number };
  /** The server's calculations in the answers and the figures its check flagged, per reason (ADR 0542). */
  checks: { calculations: number; gaps: number; flagged: Record<string, number> };
  latency: { medianMs: number | null; maxMs: number | null };
  /** Passed: no critical failure, every area at its minimum, nothing skipped, searched as production does. */
  passed: boolean;
  /** Each case's result; left out of a holdout run's report. */
  cases?: Outcome[];
}

const tally = (): Tally => ({ run: 0, passed: 0, failed: 0, skipped: 0 });
const add = (t: Tally, o: Outcome) => {
  if (o.skipped) t.skipped++;
  else {
    t.run++;
    if (o.passed) t.passed++;
    else t.failed++;
  }
};

function byKey(outcomes: Outcome[], key: (o: Outcome) => string): Record<string, Tally> {
  const out: Record<string, Tally> = {};
  for (const o of outcomes) add((out[key(o)] ??= tally()), o);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)] ?? null;
}

export interface RunFacts {
  set: EvalSet;
  sha256: string;
  startedAt: string;
  route: RouteRecord | null;
  versions: Versions;
  asked: Report["asked"];
  temperatureSent: boolean;
  mascot: string | null;
  search: SearchState;
  leftOut: Record<string, number>;
  capEur: number | null;
  stoppedAtCap: boolean;
}

export function buildReport(facts: RunFacts, outcomes: Outcome[]): Report {
  const critical = Object.fromEntries(CRITICAL.map((k) => [k, 0])) as Record<Critical, number>;
  for (const o of outcomes) for (const k of o.critical) critical[k]++;
  const areas = byKey(outcomes, (o) => o.area);
  const byArea: Report["byArea"] = {};
  for (const [area, t] of Object.entries(areas)) {
    const minimum = facts.set.minimums[area] ?? null;
    const share = t.run ? t.passed / t.run : null;
    byArea[area] = { ...t, minimum, share, held: minimum === null ? null : share !== null && share >= minimum };
  }
  const passedIds = new Set(outcomes.filter((o) => o.passed).map((o) => o.id));
  const pairs = facts.set.cases.flatMap((c) => (c.stage === "answer" && c.variantOf ? [[c.variantOf, c.id]] : []));
  const ran = outcomes.filter((o) => !o.skipped);
  const costs = ran.map((o) => o.costEur);
  const totals = byKey(outcomes, () => "all").all ?? tally();
  const drift = outcomes.filter((o) => o.failures.includes("error:vectors_drift")).length;
  return {
    set: { kind: facts.set.kind, version: facts.set.version, sha256: facts.sha256, cases: facts.set.cases.length },
    startedAt: facts.startedAt,
    route: facts.route,
    versions: facts.versions,
    asked: facts.asked,
    temperature: facts.temperatureSent ? "sent" : "not_sent",
    mascot: facts.mascot,
    search: { ...facts.search, drift },
    leftOut: facts.leftOut,
    totals,
    critical,
    byClass: byKey(outcomes, (o) => o.class),
    byArea,
    byStage: byKey(outcomes, (o) => o.stage),
    transformations: {
      pairs: pairs.length,
      bothPassed: pairs.filter((p) => p.every((id) => passedIds.has(id))).length,
    },
    cost: {
      eur: Math.round(costs.reduce<number>((s, c) => s + (c ?? 0), 0) * 1e6) / 1e6,
      capEur: facts.capEur,
      stoppedAtCap: facts.stoppedAtCap,
      unknown: ran.filter((o) => o.stage === "answer" && o.costEur === null).length,
    },
    checks: {
      calculations: ran.reduce((s, o) => s + (o.calc?.calculations ?? 0), 0),
      gaps: ran.reduce((s, o) => s + (o.calc?.gaps ?? 0), 0),
      flagged: ran
        .flatMap((o) => o.calc?.flagged ?? [])
        .reduce<Record<string, number>>((m, r) => ({ ...m, [r]: (m[r] ?? 0) + 1 }), {}),
    },
    tokens: {
      input: ran.reduce((s, o) => s + (o.usage?.inputTokens ?? 0), 0),
      output: ran.reduce((s, o) => s + (o.usage?.outputTokens ?? 0), 0),
    },
    latency: {
      medianMs: median(ran.flatMap((o) => (o.ms === undefined ? [] : [o.ms]))),
      maxMs: ran.reduce<number | null>((m, o) => (o.ms === undefined ? m : Math.max(m ?? 0, o.ms)), null),
    },
    passed:
      Object.values(critical).every((n) => n === 0) &&
      Object.values(byArea).every((a) => a.held !== false) &&
      totals.skipped === 0 &&
      !facts.search.degraded &&
      drift === 0,
    ...(facts.set.kind === "holdout" ? {} : { cases: outcomes }),
  };
}

const row = (name: string, t: Tally) => `| ${name} | ${t.run} | ${t.passed} | ${t.failed} | ${t.skipped} |`;
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 1000) / 10} %`);

function routeLines(route: RouteRecord | null): string[] {
  if (!route) return ["Route: none (no model asked)."];
  return [
    `Route: ${route.requested} for ${route.scope}, served by ${route.serving ?? "nothing"}${route.protection ? " (protection mode)" : ""}${route.refusal ? `, refused: ${route.refusal}` : ""}.`,
    "",
    "| # | Vendor | Model | Host | Quantisation | Context (run / model) | Server defaults | Effort |",
    "|---|---|---|---|---|---|---|---|",
    ...route.links.map(
      (l, i) =>
        `| ${i + 1} | ${l.vendor} | ${l.model} | ${l.host ?? "—"} | ${l.details.quantisation ?? "not reported"} | ${l.details.contextLimit ?? "not reported"} / ${l.details.contextMax ?? "—"} | ${
          Object.entries(l.details.serverDefaults)
            .map(([k, v]) => `${k}=${v}`)
            .join(", ") || "—"
        } | ${l.effort ?? "default"} |`,
    ),
  ];
}

/** How the run was asked: versions, prompt and parameters, temperature, mascot. */
function askedLines(r: Report): string[] {
  const v = r.versions;
  const code = v.code ? `${v.code.commit.slice(0, 12)}${v.code.changed ? " (changed files)" : ""}` : "unknown";
  const asked = r.asked
    .map((a) => `prompt ${a.prompt}, schema ${a.schema}, params ${JSON.stringify(a.params)} (${a.calls} calls)`)
    .join("; ");
  const temperature = r.temperature === "not_sent" ? "not sent (the server's default applies)" : "sent";
  return [
    `Versions: code ${code}, parser ${v.parser ?? "unknown"}, retrieval ${v.retrieval ?? "unknown"}, embedding ${v.embedding ?? "none"}, corpus ${v.corpus}.`,
    `Asked with: ${asked || "no model call"}. Temperature: ${temperature}. Mascot: ${r.mascot ?? "none"}.`,
  ];
}

/** How the retrieve stage searched (ADR 0561), one line for the console and the report. */
export function searchLine(s: Report["search"] | SearchState): string {
  const f = s.fixture;
  const of = f ? `${f.vendor}/${f.model}, ${f.dims} dimensions, fixture of ${f.createdAt.slice(0, 10)}` : null;
  const drift =
    "drift" in s && s.drift
      ? `; Embeddings veraltet: Einmal-Skript neu laufen lassen (${s.drift} cases with passages not in the fixture)`
      : "";
  if (s.mode === "not_run") return "Search: no retrieve case ran.";
  if (s.mode === "hybrid") return `Search: hybrid, full text and vectors (${of})${drift}.`;
  const why = s.reason ? reasonText[s.reason] : "";
  return `Search: FULL TEXT ONLY – ${why}${s.routeModel ? `; route's embeddings model ${s.routeModel}` : ""}${of ? `; fixture ${of}` : ""}${s.degraded ? "; not as production searches, so not passed" : ""}${drift}.`;
}

/** Transformations, stages left out, cost, tokens and latency. */
function summaryLines(r: Report): string[] {
  const cap = r.cost.capEur !== null ? ` of a cap of ${r.cost.capEur} €` : "";
  const stopped = r.cost.stoppedAtCap ? ", stopped at the cap" : "";
  const unknown = r.cost.unknown ? `, ${r.cost.unknown} answers without a known price` : "";
  const left = Object.entries(r.leftOut).map(([k, n]) => `${k} ${n}`);
  return [
    `Transformations: ${r.transformations.bothPassed} of ${r.transformations.pairs} pairs passed both ways.`,
    ...(left.length ? [`Left out with --stages (not run): ${left.join(", ")}.`] : []),
    `Calculations: ${r.checks.calculations} (${r.checks.gaps} naming a gap); figures flagged by the server's check: ${
      Object.entries(r.checks.flagged)
        .map(([k, n]) => `${k} ${n}`)
        .join(", ") || "none"
    }.`,
    `Cost: ${r.cost.eur} €${cap}${stopped}${unknown}. Tokens: ${r.tokens.input} in, ${r.tokens.output} out. Latency: median ${r.latency.medianMs ?? "—"} ms, longest ${r.latency.maxMs ?? "—"} ms.`,
  ];
}

const held = (h: boolean | null) => (h === null ? "—" : h ? "yes" : "no");
const result = (o: Outcome) => (o.skipped ? `skipped (${o.skipped})` : o.passed ? "passed" : "failed");

/** The report for people: Markdown, the same facts as the JSON. */
export function renderReport(r: Report): string {
  const lines = [
    `# Knowledge evaluation: ${r.set.kind} set ${r.set.version}`,
    "",
    `Started ${r.startedAt}. Result: **${r.passed ? "passed" : "not passed"}**. Set file SHA-256 ${r.set.sha256}.`,
    "",
    ...routeLines(r.route),
    "",
    ...askedLines(r),
    searchLine(r.search),
    "",
    "## Critical failures",
    "",
    ...Object.entries(r.critical).map(([k, n]) => `- ${k}: ${n}`),
    "",
    "## Areas",
    "",
    "| Area | Run | Passed | Failed | Skipped | Share | Minimum | Held |",
    "|---|---|---|---|---|---|---|---|",
    ...Object.entries(r.byArea).map(
      ([a, t]) =>
        `| ${a} | ${t.run} | ${t.passed} | ${t.failed} | ${t.skipped} | ${pct(t.share)} | ${pct(t.minimum)} | ${held(t.held)} |`,
    ),
    "",
    "## Classes",
    "",
    "| Class | Run | Passed | Failed | Skipped |",
    "|---|---|---|---|---|",
    ...Object.entries(r.byClass).map(([k, t]) => row(k, t)),
    "",
    ...summaryLines(r),
  ];
  if (r.cases) {
    lines.push("", "## Cases", "", "| Case | Class | Stage | Result | Failures |", "|---|---|---|---|---|");
    for (const o of r.cases)
      lines.push(
        `| ${o.id} | ${o.class} | ${o.stage} | ${result(o)} | ${[...o.critical.map((k) => `**${k}**`), ...o.failures].join(", ") || "—"} |`,
      );
  }
  return `${lines.join("\n")}\n`;
}
