import type { ChainLink } from "./connections.js";
import type { FellBack } from "./provider.js";

/**
 * A model given up before the answering one (ADR 0155, 0546): who it was, the code the record
 * keeps, and why in words (an error's message, at most 300 characters) for messages and logs only.
 */
export const gaveUp = (
  link: Pick<ChainLink, "modelId" | "connectionId" | "vendor" | "model">,
  code: string,
  why: unknown,
): FellBack => ({
  modelId: link.modelId,
  connectionId: link.connectionId,
  vendor: link.vendor,
  model: link.model,
  code,
  error: (typeof why === "string" ? why : why instanceof Error ? why.message : String(why)).slice(0, 300),
});

/**
 * What `ai_usage.fell_back` keeps of a call's fallbacks (ADR 0546): per model given up before the
 * answering one, which model and connection it was and the code of the reason. Technical data only:
 * no prompt, no answer, no words of the provider (`FellBack.error` stays in memory).
 */
export interface FellBackRow {
  modelId: string;
  connectionId: string;
  vendor: string;
  model: string;
  code: string;
}

/** The value for `ai_usage.fell_back`: null when the first model answered, else one entry per model given up. */
export function fellBackRow(fellBack: readonly FellBack[] | undefined): FellBackRow[] | null {
  if (!fellBack?.length) return null;
  return fellBack.map(({ modelId, connectionId, vendor, model, code }) => ({
    modelId,
    connectionId,
    vendor,
    model,
    code,
  }));
}
