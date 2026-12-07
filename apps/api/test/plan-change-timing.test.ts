import { describe, expect, it } from "vitest";
import { planChangeTiming } from "@academy/contracts";

// When a plan change takes effect (ADR 0412).
const month = (totalCents: number) => ({ interval: "month" as const, totalCents });
const year = (totalCents: number) => ({ interval: "year" as const, totalCents });

describe("planChangeTiming", () => {
  it("takes more at once and less at the end of the term", () => {
    expect(planChangeTiming(month(69900), month(249000))).toBe("now");
    expect(planChangeTiming(month(249000), month(69900))).toBe("period_end");
    expect(planChangeTiming(year(699000), year(2490000))).toBe("now");
  });

  it("takes monthly to yearly at once only when the year costs at least today's month", () => {
    // A dear monthly plan to a yearly one cheaper than its month: at the term's end (no credit left over).
    expect(planChangeTiming(month(249000), year(199000))).toBe("period_end");
    // Monthly to a yearly plan that costs at least the month: at once, the month's rest is used up in the year.
    expect(planChangeTiming(month(69900), year(699000))).toBe("now");
    expect(planChangeTiming(month(249000), year(699000))).toBe("now");
    // Yearly to monthly always waits: at once the unused rest of the year would come back as credit.
    expect(planChangeTiming(year(699000), month(249000))).toBe("period_end");
  });
});
