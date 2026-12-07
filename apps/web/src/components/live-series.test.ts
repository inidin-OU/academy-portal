import { describe, expect, it } from "vitest";
import { emptySeries, seriesStarts } from "./live-series";

// A live series is entered in the viewer's zone and keeps its wall clock over a change of time (ADR 0535
// addendum Z6): fixed dates only.
describe("seriesStarts", () => {
  it("keeps 18:00 in Paris every week over the change of time on 25 October 2026", () => {
    const weekly = { ...emptySeries(), repeat: "weekly" as const, everyWeeks: 1, count: 3 };
    expect(seriesStarts("2026-10-18T18:00", weekly, "Europe/Paris")).toEqual([
      "2026-10-18T16:00:00.000Z",
      "2026-10-25T17:00:00.000Z",
      "2026-11-01T17:00:00.000Z",
    ]);
  });

  it("reads the first date in the viewer's zone, not the browser's", () => {
    const once = emptySeries();
    expect(seriesStarts("2026-12-02T09:30", once, "Asia/Kolkata")).toEqual(["2026-12-02T04:00:00.000Z"]);
    expect(seriesStarts("2026-12-02T09:30", once, "America/New_York")).toEqual(["2026-12-02T14:30:00.000Z"]);
    expect(seriesStarts("", once, "Europe/Paris")).toEqual([]);
  });

  it("puts more days at the first date's time, in date order and each once, over 29 March 2026", () => {
    const days = { ...emptySeries(), repeat: "days" as const, days: ["2026-03-30", "2026-03-27", "2026-03-30", "x"] };
    expect(seriesStarts("2026-03-28T10:00", days, "Europe/Paris")).toEqual([
      "2026-03-27T09:00:00.000Z",
      "2026-03-28T09:00:00.000Z",
      "2026-03-30T08:00:00.000Z",
    ]);
  });
});
