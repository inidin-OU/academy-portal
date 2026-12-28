import { describe, expect, it } from "vitest";
import { creditCause, creditGone } from "../src/ai/no-credit.js";
import { providerCode, ProviderError } from "../src/integrations/http.js";
import { refusal } from "../src/knowledge/tables/read-table.js";

/** ADR 0527: the providers' own codes first, their words only where they give none. */
describe("providers' error codes", () => {
  it("are read from the answer, the most specific first", () => {
    // Google: a reason in the details beats its general status.
    expect(
      providerCode({
        error: { code: 400, status: "INVALID_ARGUMENT", message: "x", details: [{ reason: "API_KEY_INVALID" }] },
      }),
    ).toBe("API_KEY_INVALID");
    expect(providerCode({ error: { code: "model_not_found", message: "The model does not exist" } })).toBe(
      "model_not_found",
    );
    expect(providerCode({ type: "error", error: { type: "billing_error", message: "…" } })).toBe("billing_error");
    expect(providerCode({ detail: { status: "quota_exceeded", message: "…" } })).toBe("quota_exceeded");
    expect(providerCode({ code: "invalid_key" })).toBe("invalid_key");
    // Words only, or nothing: no code.
    expect(providerCode({ error: "Invalid or missing API key" })).toBeNull();
    expect(providerCode(undefined)).toBeNull();
  });

  it("decide before the words, which stay as a fallback", () => {
    expect(creditGone(new ProviderError("OpenAI", 429, "Too many requests", "insufficient_quota"))).toBe(true);
    expect(creditGone({ status: 400, message: "anything", error: { type: "billing_error" } })).toBe(true);
    expect(creditGone(new ProviderError("Anthropic", 400, "Your credit balance is too low"))).toBe(true);
    expect(creditGone(new ProviderError("OpenAI", 429, "Rate limit reached", "rate_limit_exceeded"))).toBe(false);
    // What said so: the code before the words, a 402 without one as a payment problem.
    expect(creditCause(new ProviderError("OpenAI", 429, "Your credit balance", "insufficient_quota"))).toBe(
      "insufficient_quota",
    );
    expect(creditCause({ status: 402, message: "anything" })).toBe("payment_required");
    expect(creditCause({ status: 400, message: "Billing details are missing for this project" })).toBeNull();
  });

  it("count a V8 that aborted for its heap as too large, whatever its last words", () => {
    expect(refusal(null, "SIGABRT", "some new wording\n")).toBe("table_too_large");
    expect(refusal(134, null, "")).toBe("table_too_large");
    expect(refusal(1, null, "Error: something else\n")).toBe("table_reader_failed");
  });
});
