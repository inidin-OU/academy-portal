import { costOf } from "../ai/gateway.js";
import type { LlmProvider } from "../ai/provider.js";
import type { RoutedLink } from "../ai/routed.js";
import { askAnswer, answerRequest, type EvalMascot } from "./answer.js";
import { judgeAnswer, outcome, type Outcome } from "./checks.js";
import { buildReport, type Report } from "./report.js";
import { paidLink, type RouteRecord } from "./route.js";
import { NO_EXPECT, type AnswerEvalCase, type EvalCase, type FaultEvalCase, type LoadedSet } from "./sets.js";
import { runIngest, type IngestDeps } from "./ingest.js";
import { runRetrieve, type ScratchDeps } from "./retrieve.js";
import { runDedupe, runFault, runMask } from "./stages.js";
import { NOT_RUN, type SearchState } from "./vectors.js";
import type { Versions } from "./versions.js";

/**
 * Runs a set (ADR 0543): each case by its stage, the model ones through the route's provider and
 * within the cost cap: before a call whose estimate would pass the cap, the run stops and the rest is
 * counted as skipped. Progress of a holdout run names no case.
 */

export interface RunDeps {
  /** The route's models behind the product's router; null when the route would refuse. */
  provider: LlmProvider | null;
  /** The same models one by one, for the fault stage. */
  links: RoutedLink[];
  route: RouteRecord | null;
  versions: Versions;
  /** The organisation's zone: a case's calculations count in it unless the case names its own (ADR 0542). */
  zone: string;
  /** The mascot the organisation's members see, sent with each answer as in production; null: none or switched off. */
  mascot: EvalMascot | null;
  capEur: number | null;
  timeoutMs: number;
  /** How long the faulted model of a stall case may stay silent (ADR 0544); 1 s when left out. */
  stallMs?: number;
  /** The run's start, and a clock for latencies (fixed in tests). */
  now: () => Date;
  clock: () => number;
  log: (line: string) => void;
  /** Reading files (ingest stage); null: not set up here. */
  ingest: IngestDeps | null;
  /** A scratch database for the retrieve stage; null: none given. With the fixture's vectors in it, the search is hybrid (ADR 0561). */
  scratch: ScratchDeps | null;
  /** How the retrieve stage searches, worked out before the run (`planSearch`); left out: not run. */
  search?: SearchState;
  /** Only these stages run (`--stages`); the others' cases are left out and counted as such. Null: all. */
  stages: ReadonlySet<EvalCase["stage"]> | null;
}

/** Output tokens an answer is reckoned with before it is asked. */
const OUTPUT_GUESS = 1_500;

/** What a case may cost at most, by the dearest model of the route: its text in tokens (4 characters each) and an answer. */
export function estimateEur(c: AnswerEvalCase | FaultEvalCase, route: RouteRecord | null): number {
  const req = answerRequest({
    ...c,
    stage: "answer",
    history: "history" in c ? c.history : [],
    conflicts: [],
    expect: none,
  });
  const chars = req.system.length + JSON.stringify(req.turn).length + JSON.stringify(req.history).length;
  const tokensIn = Math.ceil(chars / 4);
  const dearest = (route?.links ?? []).reduce(
    (m, l) => Math.max(m, (tokensIn * (l.inputPrice ?? 0) + OUTPUT_GUESS * (l.outputPrice ?? 0)) / 1e6),
    0,
  );
  return dearest;
}

const none = NO_EXPECT;

/** An error as a code: an HTTP status or the error's kind, never its message (it may quote the request). */
export const errorCode = (err: unknown) => {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") return `error:http_${status}`;
  const name = (err as { name?: unknown } | null)?.name;
  return `error:${typeof name === "string" && /^\w{1,40}$/.test(name) ? name : "unknown"}`;
};

type Asked = Report["asked"];
function noteAsked(asked: Asked, run: { prompt: string; schema: string; params: Record<string, unknown> } | undefined) {
  if (!run) return;
  const same = asked.find(
    (a) =>
      a.prompt === run.prompt && a.schema === run.schema && JSON.stringify(a.params) === JSON.stringify(run.params),
  );
  if (same) same.calls++;
  else asked.push({ ...run, calls: 1 });
}

async function answerCase(c: AnswerEvalCase, provider: LlmProvider, deps: RunDeps, asked: Asked): Promise<Outcome> {
  const started = deps.clock();
  try {
    const call = await askAnswer(provider, c, {
      timeoutMs: deps.timeoutMs,
      contextLimit: deps.route?.links[0]?.details.contextLimit ?? null,
      mascot: deps.mascot,
      calc: { now: deps.now(), zone: deps.zone },
    });
    noteAsked(asked, call.run);
    const served = deps.route?.links.find((l) => l.modelId === call.servedBy?.modelId);
    // The context of the model that answered, when another than the first one did.
    const judged = judgeAnswer(c, { ...call, contextLimit: served?.details.contextLimit ?? call.contextLimit });
    // A free model (an own server without prices) costs nothing; a vendor's without prices is unknown.
    const costEur = costOf(call.usage, call.servedBy) ?? (served && !paidLink(served) ? 0 : null);
    const calc = {
      calculations: call.calculations?.length ?? 0,
      gaps: (call.calculations ?? []).filter((k) => k.gap).length,
      flagged: (call.figuresChecked ?? []).map((f) => f.reason),
    };
    return { ...judged, ms: Math.round(deps.clock() - started), usage: call.usage, costEur, calc };
  } catch (err) {
    return { ...outcome(c, [errorCode(err)], []), ms: Math.round(deps.clock() - started), costEur: 0 };
  }
}

async function runCase(c: EvalCase, deps: RunDeps, asked: Asked): Promise<Outcome> {
  switch (c.stage) {
    case "mask":
      return runMask(c);
    case "dedupe":
      return runDedupe(c);
    case "answer":
      return deps.provider
        ? answerCase(c, deps.provider, deps, asked)
        : { ...outcome(c, [], []), passed: false, skipped: "route_refused" };
    case "fault": {
      const started = deps.clock();
      const result = await runFault(c, deps.links, { timeoutMs: deps.timeoutMs, stallMs: deps.stallMs });
      return { ...result, ms: Math.round(deps.clock() - started) };
    }
    case "ingest":
      return deps.ingest ? runIngest(c, deps.ingest) : { ...outcome(c, [], []), passed: false, skipped: "not_set_up" };
    case "retrieve":
      return deps.scratch
        ? runRetrieve(c, deps.scratch)
        : { ...outcome(c, [], []), passed: false, skipped: "needs_scratch_db" };
  }
}

const needsModel = (c: EvalCase): c is AnswerEvalCase | FaultEvalCase => c.stage === "answer" || c.stage === "fault";

export async function runSet(loaded: LoadedSet, deps: RunDeps): Promise<Report> {
  const { set } = loaded;
  const holdout = set.kind === "holdout";
  const startedAt = deps.now().toISOString();
  const outcomes: Outcome[] = [];
  const asked: Asked = [];
  let spent = 0;
  let stoppedAtCap = false;
  const leftOut: Record<string, number> = {};
  for (const [i, c] of set.cases.entries()) {
    if (deps.stages && !deps.stages.has(c.stage)) {
      leftOut[c.stage] = (leftOut[c.stage] ?? 0) + 1;
      continue;
    }
    let o: Outcome;
    if (needsModel(c) && (!deps.provider || !deps.links.length))
      o = { ...outcome(c, [], []), passed: false, skipped: "route_refused" };
    else if (
      needsModel(c) &&
      deps.capEur !== null &&
      (stoppedAtCap || spent + estimateEur(c, deps.route) > deps.capEur)
    ) {
      stoppedAtCap = true;
      o = { ...outcome(c, [], []), passed: false, skipped: "cost_cap" };
    } else o = await runCase(c, deps, asked);
    spent += o.costEur ?? 0;
    outcomes.push(o);
    deps.log(
      holdout
        ? `${i + 1}/${set.cases.length}`
        : `${c.id}: ${o.skipped ? `skipped (${o.skipped})` : o.passed ? "passed" : "failed"}`,
    );
  }
  return buildReport(
    {
      set,
      sha256: loaded.sha256,
      startedAt,
      route: deps.route,
      versions: deps.versions,
      asked,
      temperatureSent: asked.some((a) => "temperature" in a.params),
      capEur: deps.capEur,
      stoppedAtCap,
      mascot: deps.mascot?.name ?? null,
      search: deps.search ?? NOT_RUN,
      leftOut,
    },
    outcomes,
  );
}
