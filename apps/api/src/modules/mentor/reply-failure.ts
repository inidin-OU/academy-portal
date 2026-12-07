import type { FastifyBaseLogger } from "fastify";
import type { MentorStreamEvent } from "@academy/contracts";
import { RefusalError } from "../../ai/provider.js";
import { StreamStalledError } from "../../ai/stream-watch.js";

/**
 * What a reply that failed tells the learner (the page shows `mentor.errors.<code>`, drops what it
 * showed and puts the question back): the model refused, the model went silent past its limit
 * (ADR 0544), or the mentor is unavailable. Nothing of the answer is stored in any of them.
 */
export function replyFailure(err: unknown, log: Pick<FastifyBaseLogger, "warn" | "error">): MentorStreamEvent {
  if (err instanceof RefusalError)
    return { type: "error", code: "refused", message: "The mentor can't help with that request." };
  if (err instanceof StreamStalledError) {
    log.warn({ phase: err.phase, shown: err.shown }, "mentor reply stalled");
    return {
      type: "error",
      code: "stalled",
      message: "The AI stopped answering before its answer was complete. Please send your question again.",
    };
  }
  log.error({ err }, "mentor reply failed");
  return { type: "error", code: "unavailable", message: "The mentor is unavailable right now. Please try again." };
}
