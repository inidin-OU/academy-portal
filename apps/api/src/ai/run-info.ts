import { createHash } from "node:crypto";
import { z } from "zod";

/**
 * How a model call was asked (ADR 0510, quality strategy rule 7, test class META-03): which prompt,
 * which output contract and which inference parameters went to the provider. It goes into the
 * usage record next to the model, so a run can be repeated and compared after a change.
 */
export interface RunInfo {
  /** The task prompt (the system text the caller gave): `p-` and the start of its SHA-256. */
  prompt: string;
  /** The output contract: a JSON Schema (`s-`), numbered citations (`c-`) or Anthropic's search results (`search_result`). */
  schema: string;
  /** The inference parameters as sent: output limit, effort or thinking, response format, a temperature when one is set. */
  params: Record<string, unknown>;
}

const short = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** A prompt's version: changes whenever a word of it changes. */
export const promptVersion = (system: string) => `p-${short(system)}`;

/** A JSON Schema's version, from the schema the model is held to. */
export const schemaVersion = (schema: z.ZodType) => `s-${short(JSON.stringify(z.toJSONSchema(schema)))}`;

/** The version of the rules for numbered citations, for the providers that cite through [n] markers. */
export const citationVersion = (rules: string) => `c-${short(rules)}`;
