/** Whether a provider's error says its account is out of credit, and by what: a fixed name, never the provider's words. */
import { providerCode } from "../integrations/http.js";

/**
 * The vendors' codes for an account without money, checked first (ADR 0527): OpenAI's `insufficient_quota`,
 * Anthropic's `billing_error` (HTTP 402: a payment problem, which can come with money still on the account)
 * and `billing_not_active`.
 */
const CREDIT_CODES = new Set(["insufficient_quota", "billing_error", "billing_not_active"]);

/**
 * The vendors' words for it, each with the name it is recorded under. Only whole phrases: a bare
 * "billing" also stands in errors that have nothing to do with credit, and filed one as "no credit".
 */
const CREDIT_WORDS: readonly [RegExp, string][] = [
  // Anthropic: "Your credit balance is too low to access the Anthropic API."
  [/credit balance/i, "credit_balance"],
  // OpenAI and Gemini: "You exceeded your current quota, please check your plan and billing details."
  [/exceeded your current quota/i, "current_quota"],
  [/insufficient[_ ]quota/i, "insufficient_quota"],
  [/payment required/i, "payment_required"],
  [/out of credits?/i, "out_of_credits"],
  [/quota exceeded/i, "quota_exceeded"],
  [/resource_exhausted.*quota/i, "resource_exhausted"],
];

/** A vendor's code as a cause name: lower case, letters and underscores, as the outage log accepts (`[a-z_]{1,32}`). */
const causeName = (code: string) =>
  code
    .toLowerCase()
    .replace(/[^a-z_]+/g, "_")
    .slice(0, 32) || "code";

/** The vendor's own code on an error, wherever its SDK or our client put it (ADR 0527). */
function vendorCode(e: { code?: unknown; type?: unknown; error?: unknown }): string | null {
  // Ours and OpenAI's SDK: `code`; Anthropic's SDK: `type` and the whole answer in `error`; OpenAI's SDK: `error` is the inner object.
  const direct = [e.code, e.type].find((c): c is string => typeof c === "string" && CREDIT_CODES.has(c));
  if (direct) return direct;
  const inner = e.error as { type?: unknown; code?: unknown } | undefined;
  const flat = [inner?.code, inner?.type].find((c): c is string => typeof c === "string" && CREDIT_CODES.has(c));
  if (flat) return flat;
  const nested = providerCode(e.error);
  return nested && CREDIT_CODES.has(nested) ? nested : null;
}

/**
 * Why the error says the account is out of credit, as a fixed name (`billing_error`, `credit_balance`,
 * `payment_required` …), or null when it doesn't. The vendor's code first, then HTTP 402, then its words.
 */
export function creditCause(err: unknown): string | null {
  const e = err as { status?: unknown; message?: unknown; code?: unknown; type?: unknown; error?: unknown } | null;
  if (!e || typeof e !== "object") return null;
  const code = vendorCode(e);
  if (code) return causeName(code);
  if (e.status === 402) return "payment_required";
  if (typeof e.message !== "string") return null;
  return CREDIT_WORDS.find(([words]) => words.test(e.message as string))?.[1] ?? null;
}

/** Whether the error says the account is out of credit. */
export const creditGone = (err: unknown): boolean => creditCause(err) !== null;
