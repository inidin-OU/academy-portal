import { describe, expect, it } from "vitest";
import {
  contractFromQuery,
  prefillReference,
  REFERENCE_PREFILL_MAX,
  stillWithdrawable,
  withdrawHereHref,
} from "./withdraw-here";

describe("withdrawal button at a purchase", () => {
  it("links the signed-in form with the contract and the reference", () => {
    const href = withdrawHereHref("organisation", "Acme School · 0b5c0f9e-1111-4222-8333-944445555666");
    expect(href.startsWith("/cancel?")).toBe(true);
    const q = new URLSearchParams(href.slice("/cancel?".length));
    expect(q.get("type")).toBe("withdrawal");
    expect(q.get("contract")).toBe("organisation");
    expect(q.get("reference")).toBe("Acme School · 0b5c0f9e-1111-4222-8333-944445555666");
    expect(withdrawHereHref("premium")).toBe("/cancel?type=withdrawal&contract=premium");
  });

  it("fills in only a short plain reference", () => {
    expect(prefillReference(null)).toBe("");
    expect(prefillReference("  a\u0000b\r\nc" + String.fromCharCode(0x2028) + "d  ")).toBe("a b c d");
    const long = prefillReference("x".repeat(500));
    expect(long).toHaveLength(REFERENCE_PREFILL_MAX);
    // Characters, not UTF-16 halves: an emoji at the edge is never cut in two.
    expect(prefillReference("😀".repeat(200))).toBe("😀".repeat(REFERENCE_PREFILL_MAX));
  });

  it("knows only the three contracts", () => {
    expect(contractFromQuery("academy")).toBe("academy");
    expect(contractFromQuery("someone-else")).toBeNull();
    expect(contractFromQuery(null)).toBeNull();
  });

  it("shows the button only while the server's date lies ahead", () => {
    const now = Date.parse("2026-11-09T12:00:00Z");
    expect(stillWithdrawable("2026-11-20T00:00:00Z", now)).toBe(true);
    expect(stillWithdrawable("2026-11-09T11:59:59Z", now)).toBe(false);
    expect(stillWithdrawable(null, now)).toBe(false);
  });
});
