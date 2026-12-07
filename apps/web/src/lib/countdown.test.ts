import { describe, expect, it } from "vitest";
import { timeUntil } from "./countdown";
import { fromZonedInput } from "./time-zone";

// Calendar months count in the viewer's zone (ADR 0535 addendum Z6); these tests view from Paris, with the wall
// clock of Paris (months from 0 as in Date). In summer, so no change of time falls in between.
const ZONE = "Europe/Paris";
const pad = (n: number) => String(n).padStart(2, "0");
const paris = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) =>
  new Date(
    new Date(fromZonedInput(`${y}-${pad(mo + 1)}-${pad(d)}T${pad(h)}:${pad(mi)}`, ZONE) ?? "").getTime() + s * 1000,
  );
const now = paris(2026, 5, 10, 20, 0, 0);
const at = (y: number, mo: number, d: number, h?: number, mi?: number, s?: number) =>
  timeUntil(paris(y, mo, d, h, mi, s), now, ZONE);

describe("timeUntil", () => {
  it("counts minutes and seconds within the hour", () => {
    expect(at(2026, 5, 10, 20, 4, 27)).toEqual([
      { unit: "minutes", value: 4 },
      { unit: "seconds", value: 27 },
    ]);
  });

  it("counts hours and minutes within the day", () => {
    expect(at(2026, 5, 11, 7, 30)).toEqual([
      { unit: "hours", value: 11 },
      { unit: "minutes", value: 30 },
    ]);
  });

  it("counts days and hours within the month, not thousands of minutes", () => {
    expect(at(2026, 5, 13, 9, 0)).toEqual([
      { unit: "days", value: 2 },
      { unit: "hours", value: 13 },
    ]);
  });

  it("counts calendar months and days within the year", () => {
    expect(at(2026, 7, 22, 23, 0)).toEqual([
      { unit: "months", value: 2 },
      { unit: "days", value: 12 },
    ]);
    // Not quite a month yet: still in days.
    expect(at(2026, 6, 9, 20, 0)).toEqual([
      { unit: "days", value: 29 },
      { unit: "hours", value: 0 },
    ]);
  });

  it("counts years and months beyond that", () => {
    expect(at(2027, 9, 1, 9, 0)).toEqual([
      { unit: "years", value: 1 },
      { unit: "months", value: 3 },
    ]);
  });

  it("is over once the start is reached", () => {
    expect(at(2026, 5, 10, 20, 0, 0)).toBeNull();
    expect(at(2026, 5, 10, 19, 0)).toBeNull();
  });

  it("counts the months in the viewer's zone: 1 July to 1 August in Auckland is 30 June to 31 July in Paris", () => {
    // 00:30 in Auckland is 14:30 the day before in Paris (UTC 12:30).
    const from = new Date("2026-06-30T12:30:00Z");
    const to = new Date("2026-07-31T12:30:00Z");
    expect(timeUntil(to, from, "Pacific/Auckland")).toEqual([
      { unit: "months", value: 1 },
      { unit: "days", value: 0 },
    ]);
    expect(timeUntil(to, from, "Europe/Paris")).toEqual([
      { unit: "months", value: 1 },
      { unit: "days", value: 1 },
    ]);
  });
});
