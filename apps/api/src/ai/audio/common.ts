/** What the speech parts share: an OpenAI-compatible base, the key header and the record of who answered. */
import type { AiVendor } from "@academy/contracts";
import type { ChainLink } from "../connections.js";
import type { FellBack, ServedBy } from "../provider.js";

/** An OpenAI-compatible API base: /v1 added when it isn't given. */
export const v1 = (url: string) => {
  const base = url.replace(/\/$/, "");
  return base.endsWith("/v1") ? base : `${base}/v1`;
};

/** The bearer header for a key; none without one (an own server may need none). */
export const auth = (apiKey: string | null | undefined): Record<string, string> =>
  apiKey ? { authorization: `Bearer ${apiKey}` } : {};

/** Who answered, and what it cost, for the record. */
export interface AudioServed extends ServedBy {
  model: string;
  vendor: AiVendor;
  costEur: number | null;
  /** Seconds of audio heard or spoken live, characters read aloud (ADR 0237). */
  seconds?: number;
  characters?: number;
}

/** The record of a provider that answered: its link, the cost, the amount and the models given up before it. */
export const served = (
  link: ChainLink,
  costEur: number | null,
  amount: { seconds?: number; characters?: number } = {},
  /** The models given up before it (ADR 0546). */
  fellBack: FellBack[] = [],
): AudioServed => ({
  ...amount,
  ...(fellBack.length ? { fellBack } : {}),
  modelId: link.modelId,
  connectionId: link.connectionId,
  inputPrice: link.inputPrice,
  outputPrice: link.outputPrice,
  model: link.model,
  vendor: link.vendor,
  costEur,
});
