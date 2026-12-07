import { redact } from "../ai/gateway.js";
import { replacePhones } from "../ai/phones.js";
import { Breaker, RoutedProvider, type RoutedLink } from "../ai/routed.js";
import type { LlmProvider } from "../ai/provider.js";
import { DEFAULT_STREAMING, limitsFor, StreamStalledError } from "../ai/stream-watch.js";
import { dropDuplicates } from "../knowledge/codes.js";
import { PeopleRemover } from "../knowledge/people.js";
import { answerRequest } from "./answer.js";
import { normalise, outcome, type Outcome } from "./checks.js";
import { NO_EXPECT, type DedupeEvalCase, type FaultEvalCase, type MaskEvalCase } from "./sets.js";

/**
 * The stages that need no model or only a simulated one (ADR 0543): masking (PII-*), duplicates
 * (RET-04) and a route's failures (LLM-04). They run the product's own functions.
 */

/** PII-*: what leaves for a provider (`redact`) or what a document keeps without its people. */
export function runMask(c: MaskEvalCase): Outcome {
  const out = masked(c);
  const text = normalise(out);
  const failures = [
    ...c.expect.gone.flatMap((v, i) => (text.includes(normalise(v)) ? [`left:${i}`] : [])),
    ...c.expect.kept.flatMap((v, i) => (text.includes(normalise(v)) ? [] : [`changed:${i}`])),
    ...(c.expect.output !== undefined && out !== c.expect.output ? ["output_differs"] : []),
  ];
  return outcome(c, failures, []);
}

function masked(c: MaskEvalCase): string {
  if (c.path === "request") return redact(c.input, c.region);
  if (c.path === "phone") return replacePhones(c.input, "[phone]", { region: c.region, field: c.field }).text;
  return new PeopleRemover({ names: c.names, columns: c.columns, ...(c.region ? { region: c.region } : {}) }).text(
    c.input,
  );
}

/** RET-04: passages that differ in a number, a negation, a unit or a version stay; losing one is critical. */
export function runDedupe(c: DedupeEvalCase): Outcome {
  const kept = new Set(dropDuplicates(c.hits.map((h) => ({ chunkId: h.id, text: h.text }))).map((h) => h.chunkId));
  const lost = c.expect.kept.filter((id) => !kept.has(id));
  const failures = [
    ...lost.map((id) => `lost:${c.hits.findIndex((h) => h.id === id)}`),
    ...c.expect.dropped.flatMap((id) => (kept.has(id) ? [`not_dropped:${c.hits.findIndex((h) => h.id === id)}`] : [])),
  ];
  return outcome(c, failures, lost.length ? ["silent_truncation"] : []);
}

/** A model of the route that fails as the case says: every call, or with a timeout before it answers. */
function failing(provider: LlmProvider, fault: "outage" | "timeout"): LlmProvider {
  const fail = () =>
    fault === "outage"
      ? Object.assign(new Error("service unavailable"), { status: 503 })
      : new DOMException("the model didn't answer in time", "TimeoutError");
  return {
    name: provider.name,
    streamTutor: () => Promise.reject(fail()),
    generateJson: () => Promise.reject(fail()),
    check: () => Promise.reject(fail()),
  };
}

/** The first piece a model that stalls mid-answer sends before it goes silent. */
const STALL_PIECE = "The help";

/**
 * A model that goes silent and doesn't listen to its signal (ADR 0544): nothing at all
 * (stall_first), or one piece of text and then nothing (stall_mid).
 */
function stalling(provider: LlmProvider, fault: "stall_first" | "stall_mid"): LlmProvider {
  return {
    name: provider.name,
    streamTutor: (_req, onText) =>
      new Promise<never>(() => {
        if (fault === "stall_mid") onText(STALL_PIECE);
      }),
    generateJson: () => new Promise<never>(() => {}),
    check: () => Promise.resolve(),
  };
}

/**
 * LLM-04: the route's models behind the product's router, with the fault put on them (outage: all;
 * timeout, stall_first, stall_mid: the first). A controlled failure, or an answer from a later model
 * of the same route, passes; an answer from a model outside the route, or a failure that names no
 * model, doesn't. A model that stalls after its first text must end the answer in a controlled way:
 * no later model may step in, nothing is shown twice (ADR 0544). The stalled model's limits are
 * `stallMs` (the others keep the platform's defaults), so a run doesn't wait minutes.
 */
export async function runFault(
  c: FaultEvalCase,
  links: RoutedLink[],
  opts: { timeoutMs: number; stallMs?: number },
): Promise<Outcome & { answeredBy?: string }> {
  const faulted = (i: number) => c.fault === "outage" || i === 0;
  const routed = links.map((l, i) => ({
    link: l.link,
    provider: !faulted(i)
      ? l.provider
      : c.fault === "outage" || c.fault === "timeout"
        ? failing(l.provider, c.fault)
        : stalling(l.provider, c.fault),
  }));
  const stallMs = opts.stallMs ?? 1000;
  const first = routed[0]?.link;
  const router = new RoutedProvider(routed, new Breaker(), undefined, {
    streamLimits: (link) =>
      link === first ? { firstOutputMs: stallMs, pauseMs: stallMs } : limitsFor(DEFAULT_STREAMING, link.vendor),
  });
  const req = answerRequest({ ...c, stage: "answer", history: [], conflicts: [], expect: emptyExpect });
  let shown = "";
  try {
    const result = await router.streamTutor(
      { ...req, signal: AbortSignal.timeout(opts.timeoutMs) },
      (d) => (shown += d),
      () => {},
    );
    const by = result.servedBy?.modelId;
    const inRoute = !!by && links.slice(1).some((l) => l.link.modelId === by);
    const failures =
      c.fault === "outage"
        ? ["answered_in_outage"]
        : c.fault === "stall_mid"
          ? ["answered_after_stall"]
          : inRoute
            ? []
            : ["answered_outside_route"];
    return { ...outcome(c, failures, []), answeredBy: by };
  } catch (err) {
    if (c.fault === "stall_mid") {
      const controlled = err instanceof StreamStalledError && err.shown;
      const failures = [
        ...(controlled ? [] : ["uncontrolled_error"]),
        ...(shown === STALL_PIECE ? [] : ["text_twice"]),
      ];
      return outcome(c, failures, []);
    }
    const named =
      typeof (err as { status?: unknown }).status === "number" ||
      err instanceof DOMException ||
      err instanceof StreamStalledError;
    return outcome(c, named ? [] : ["uncontrolled_error"], []);
  }
}

const emptyExpect = NO_EXPECT;
