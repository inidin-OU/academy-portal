import type { JsonRequest, LlmProvider } from "../ai/provider.js";
import { CallTimeoutError } from "../ai/stream-watch.js";

/**
 * How long one model call of the analysis may take: the organisation's model, and the review model,
 * which is a small model on the organisation's own server, often without a graphics card. A call that
 * hangs would otherwise hold the worker and every document behind it, with nothing to show why.
 */
export const MODEL_CALL_MS = 3 * 60_000;
export const REVIEW_CALL_MS = 5 * 60_000;
/** How long the analysis of one document may take in all, however many calls it makes. */
export const RUN_MS = 45 * 60_000;

/** The analysis of a document ran out of its time (a call or the whole run). */
export class AnalysisTimeout extends Error {
  constructor(what: string) {
    super(`the analysis took too long (${what})`);
  }
}

/** Whether a failure was a time limit: the analysis' own, the router's watch (ADR 0545), or a call given up by its signal. */
export const timedOut = (err: unknown) =>
  err instanceof AnalysisTimeout ||
  err instanceof CallTimeoutError ||
  (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError"));

/**
 * A model for one document's analysis: each call is given up after `callMs`, the document's lease
 * is renewed before each call (so a long, working analysis keeps it), and no call starts after the
 * run's deadline.
 */
export function bounded(
  provider: LlmProvider,
  callMs: number,
  { deadline, renew }: { deadline: number; renew: () => Promise<void> },
): LlmProvider {
  return {
    name: provider.name,
    streamTutor: (...args) => provider.streamTutor(...args),
    check: () => provider.check(),
    async generateJson<T>(req: JsonRequest<T>) {
      if (Date.now() >= deadline) throw new AnalysisTimeout("the whole document");
      await renew();
      return provider.generateJson({
        ...req,
        timeoutMs: Math.max(1000, Math.min(req.timeoutMs ?? callMs, deadline - Date.now())),
      });
    },
  };
}
