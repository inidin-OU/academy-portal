import { describe, expect, it } from "vitest";
import {
  EU_EEA_COUNTRIES,
  inEuEea,
  withdrawalConfirmationsApply,
  withdrawalConfirmationsRequired,
  withdrawalWaiverFor,
} from "./classes";

describe("which waiver a purchase asks for (ADR 0254)", () => {
  const now = Date.parse("2026-11-06T12:00:00Z");
  const inDays = (d: number) => new Date(now + d * 86_400_000).toISOString();

  it("asks digital content to start at once", () => {
    expect(withdrawalWaiverFor("course", null, now)).toBe("content");
    expect(withdrawalWaiverFor("offer", null, now)).toBe("content");
  });

  it("asks a service to start within the 14 days, and nothing of a session after them", () => {
    expect(withdrawalWaiverFor("mentoring", null, now)).toBe("service");
    expect(withdrawalWaiverFor("live", inDays(3), now)).toBe("service");
    expect(withdrawalWaiverFor("live", inDays(13.9), now)).toBe("service");
    expect(withdrawalWaiverFor("live", inDays(14), now)).toBeNull();
    expect(withdrawalWaiverFor("live", inDays(30), now)).toBeNull();
    // Already running, or no date known: it starts within the period.
    expect(withdrawalWaiverFor("live", inDays(-1), now)).toBe("service");
    expect(withdrawalWaiverFor("live", null, now)).toBe("service");
  });
});

describe("the two withdrawal confirmations by the seller's seat (ADR 0285)", () => {
  it("knows the 27 member states and the three other EEA states", () => {
    expect(EU_EEA_COUNTRIES).toHaveLength(30);
    expect(inEuEea("EE")).toBe(true);
    expect(inEuEea("gr")).toBe(true);
    expect(inEuEea("NO")).toBe(true);
    expect(inEuEea("CH")).toBe(false);
    expect(inEuEea("GB")).toBe(false);
    expect(inEuEea(null)).toBe(false);
  });

  it("requires them with a seat in the EU/EEA or none known, and leaves the choice elsewhere", () => {
    expect(withdrawalConfirmationsRequired(null)).toBe(true);
    expect(withdrawalConfirmationsRequired("DE")).toBe(true);
    expect(withdrawalConfirmationsRequired("US")).toBe(false);
    expect(withdrawalConfirmationsApply("DE", false)).toBe(true);
    expect(withdrawalConfirmationsApply(undefined, false)).toBe(true);
    expect(withdrawalConfirmationsApply("CH", false)).toBe(false);
    expect(withdrawalConfirmationsApply("CH", true)).toBe(true);
  });
});
