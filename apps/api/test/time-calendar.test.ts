import { describe, expect, it } from "vitest";
import {
  addDays,
  addDaysLocal,
  addMonths,
  addMonthsLocal,
  endOfLocalDay,
  instantOf,
  isoInZone,
  localDay,
  localWeekday,
  periodOf,
  startOfLocalDay,
} from "../src/time/calendar.js";
import { COMPANY_TIME_ZONE, effectiveZone, zoneOf } from "../src/time/zones.js";
import { now } from "../src/time/clock.js";
import { atInstant } from "./time.js";

// Calendar boundaries in a named zone (ADR 0535), over the plan's test matrix: changes of time in Europe, the
// USA and the southern hemisphere, half and odd offsets, the date line, the ends of a month and a year, and a
// leap day. Every expectation is an instant written out in UTC: none depends on Node's zone or the database's.

const iso = (d: Date) => d.toISOString();

describe("instantOf: a wall-clock time in a zone", () => {
  it.each([
    // zone, wall clock, instant
    ["Europe/Paris", [2026, 12, 2, 14, 0], "2026-12-02T13:00:00.000Z"],
    ["Europe/Paris", [2026, 7, 1, 14, 0], "2026-07-01T12:00:00.000Z"],
    ["Asia/Kolkata", [2026, 7, 1, 17, 30], "2026-07-01T12:00:00.000Z"],
    ["Asia/Kathmandu", [2026, 7, 1, 17, 45], "2026-07-01T12:00:00.000Z"],
    ["Pacific/Chatham", [2027, 1, 1, 0, 0], "2026-12-31T10:15:00.000Z"],
    ["Pacific/Kiritimati", [2026, 12, 2, 0, 0], "2026-12-01T10:00:00.000Z"],
    ["Pacific/Pago_Pago", [2026, 12, 1, 0, 0], "2026-12-01T11:00:00.000Z"],
    ["UTC", [2028, 2, 29, 12, 0], "2028-02-29T12:00:00.000Z"],
  ] as const)("%s %j", (zone, [y, m, d, h, mi], want) => {
    expect(iso(instantOf(zone, { year: y, month: m, day: d, hour: h, minute: mi }))).toBe(want);
  });

  it("moves a time the clocks skip forward by the skip, and takes the first of a time they pass twice", () => {
    // Paris, 28 March 2027: 02:00 → 03:00; 02:30 does not exist and means 03:30 (01:30Z).
    expect(iso(instantOf("Europe/Paris", { year: 2027, month: 3, day: 28, hour: 2, minute: 30 }))).toBe(
      "2027-03-28T01:30:00.000Z",
    );
    // Paris, 31 October 2027: 02:30 happens twice (00:30Z in summer time, 01:30Z after); the first counts.
    expect(iso(instantOf("Europe/Paris", { year: 2027, month: 10, day: 31, hour: 2, minute: 30 }))).toBe(
      "2027-10-31T00:30:00.000Z",
    );
    // New York, 14 March 2027 (02:00 → 03:00) and 7 November 2027 (02:00 → 01:00).
    expect(iso(instantOf("America/New_York", { year: 2027, month: 3, day: 14, hour: 2, minute: 30 }))).toBe(
      "2027-03-14T07:30:00.000Z",
    );
    expect(iso(instantOf("America/New_York", { year: 2027, month: 11, day: 7, hour: 1, minute: 30 }))).toBe(
      "2027-11-07T05:30:00.000Z",
    );
    // Lord Howe changes by 30 minutes: 3 October 2027, 02:00 → 02:30.
    expect(iso(instantOf("Australia/Lord_Howe", { year: 2027, month: 10, day: 3, hour: 2, minute: 15 }))).toBe(
      "2027-10-02T15:45:00.000Z",
    );
  });
});

describe("local days", () => {
  it("cuts the same instant into different days across the date line", () => {
    const at = new Date("2026-12-01T12:00:00Z");
    expect(localDay("Pacific/Kiritimati", at)).toBe("2026-12-02");
    expect(localDay("Pacific/Pago_Pago", at)).toBe("2026-12-01");
    expect(localDay("UTC", at)).toBe("2026-12-01");
  });

  it("starts and ends a day at local midnight, 23 or 25 hours long over a change of time", () => {
    expect(iso(startOfLocalDay("Europe/Paris", "2027-03-28"))).toBe("2027-03-27T23:00:00.000Z");
    expect(iso(endOfLocalDay("Europe/Paris", "2027-03-28"))).toBe("2027-03-28T22:00:00.000Z");
    expect(iso(endOfLocalDay("Europe/Paris", "2027-10-31"))).toBe("2027-10-31T23:00:00.000Z");
    expect(iso(endOfLocalDay("Pacific/Auckland", "2027-04-04"))).toBe("2027-04-04T12:00:00.000Z");
    // A deadline "until 15 March" for Tokyo and New York: two instants 14 hours apart.
    expect(iso(endOfLocalDay("Asia/Tokyo", "2027-03-15"))).toBe("2027-03-15T15:00:00.000Z");
    expect(iso(endOfLocalDay("America/New_York", "2027-03-15"))).toBe("2027-03-16T04:00:00.000Z");
  });

  it("starts the day later where a zone skips midnight", () => {
    // Santiago, 5 September 2027: 00:00 → 01:00.
    expect(iso(startOfLocalDay("America/Santiago", "2027-09-05"))).toBe("2027-09-05T04:00:00.000Z");
  });

  it("names the weekday in the zone", () => {
    const at = new Date("2026-12-06T23:30:00Z"); // Sunday in London, Monday in Paris
    expect(localWeekday("Europe/London", at)).toBe(7);
    expect(localWeekday("Europe/Paris", at)).toBe(1);
  });
});

describe("periods", () => {
  it("cuts the month and the year at local midnight: 31 December 23:30 and 1 January 00:30 in Paris", () => {
    const late = new Date("2026-12-31T22:30:00Z"); // 23:30 in Paris
    const early = new Date("2026-12-31T23:30:00Z"); // 00:30 on 1 January in Paris, still 31 December in UTC
    expect(periodOf("month", "Europe/Paris", late)).toEqual({
      start: new Date("2026-11-30T23:00:00Z"),
      next: new Date("2026-12-31T23:00:00Z"),
      key: "2026-12-01",
    });
    expect(periodOf("month", "Europe/Paris", early).key).toBe("2027-01-01");
    expect(periodOf("year", "Europe/Paris", early)).toEqual({
      start: new Date("2026-12-31T23:00:00Z"),
      next: new Date("2027-12-31T23:00:00Z"),
      key: "2027-01-01",
    });
    expect(periodOf("month", "UTC", early).key).toBe("2026-12-01");
    // The company's year has begun in Helsinki an hour before Paris.
    expect(periodOf("year", COMPANY_TIME_ZONE, new Date("2026-12-31T22:30:00Z")).key).toBe("2027-01-01");
  });

  it("cuts quarters, ISO weeks from Monday and days, over a change of time", () => {
    expect(periodOf("quarter", "Europe/Paris", new Date("2027-05-15T12:00:00Z"))).toEqual({
      start: new Date("2027-03-31T22:00:00Z"),
      next: new Date("2027-06-30T22:00:00Z"),
      key: "2027-04-01",
    });
    expect(periodOf("week", "Europe/Paris", new Date("2027-03-28T12:00:00Z"))).toEqual({
      start: new Date("2027-03-21T23:00:00Z"),
      next: new Date("2027-03-28T22:00:00Z"),
      key: "2027-03-22",
    });
    expect(periodOf("day", "Pacific/Auckland", new Date("2027-04-04T12:00:00Z"))).toEqual({
      start: new Date("2027-04-04T12:00:00Z"),
      next: new Date("2027-04-05T12:00:00Z"),
      key: "2027-04-05",
    });
  });
});

describe("adding months and days", () => {
  it("ends on the last day of a shorter month, also in a leap year", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2027-03-31", -1)).toBe("2027-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("keeps the wall-clock time in the zone", () => {
    // 31 January, 10:00 in Paris + 1 month = 28 February, 10:00 in Paris.
    expect(iso(addMonthsLocal("Europe/Paris", new Date("2027-01-31T09:00:00Z"), 1))).toBe("2027-02-28T09:00:00.000Z");
    // 20 October, 02:00 in Paris + 30 days = 19 November, 02:00 in Paris: 30 × 24 h + 1 h.
    expect(iso(addDaysLocal("Europe/Paris", new Date("2027-10-20T00:00:00Z"), 30))).toBe("2027-11-19T01:00:00.000Z");
    // Over the end of summer time in Auckland (4 April 2027).
    expect(iso(addMonthsLocal("Pacific/Auckland", new Date("2027-03-14T22:00:00Z"), 1))).toBe(
      "2027-04-14T23:00:00.000Z",
    );
  });
});

describe("zones by who initiates", () => {
  it("takes the platform's, the company's or the customer's zone", () => {
    expect(zoneOf("company")).toBe("Europe/Helsinki");
    expect(zoneOf("operation")).toBe(process.env.PLATFORM_TIME_ZONE?.trim() || "Europe/Paris");
    expect(zoneOf("customer", "America/New_York")).toBe("America/New_York");
    expect(() => zoneOf("customer")).toThrow();
  });

  it("gives a person the zone they chose, else their device's, else their organisation's, else the platform's", () => {
    expect(
      effectiveZone({ chosen: "Asia/Tokyo", detected: "Europe/Berlin", tenant: "UTC", platform: "Europe/Paris" }),
    ).toBe("Asia/Tokyo");
    expect(effectiveZone({ chosen: null, detected: "Europe/Berlin", tenant: "UTC", platform: "Europe/Paris" })).toBe(
      "Europe/Berlin",
    );
    expect(effectiveZone({ detected: "CET", tenant: "America/New_York", platform: "Europe/Paris" })).toBe(
      "America/New_York",
    );
    expect(effectiveZone({ platform: "Europe/Paris" })).toBe("Europe/Paris");
  });
});

describe("now", () => {
  it("comes from the one clock a test fixes", async () => {
    expect(await atInstant("2028-02-29T23:30:00Z", () => iso(now()))).toBe("2028-02-29T23:30:00.000Z");
    expect(await atInstant("2028-02-29T23:30:00Z", () => localDay("Europe/Paris", now()))).toBe("2028-03-01");
  });
});

describe("an instant with a zone's offset (ADR 0535 addendum Z6)", () => {
  it("writes ISO 8601 with the offset at that moment, over a change of time and with quarter hours", () => {
    expect(isoInZone(new Date("2026-12-02T13:00:00Z"), "Europe/Paris")).toBe("2026-12-02T14:00:00+01:00");
    expect(isoInZone(new Date("2026-07-02T13:00:00Z"), "Europe/Paris")).toBe("2026-07-02T15:00:00+02:00");
    expect(isoInZone(new Date("2026-12-02T23:30:00Z"), "America/New_York")).toBe("2026-12-02T18:30:00-05:00");
    expect(isoInZone(new Date("2026-12-02T23:30:00Z"), "Asia/Kathmandu")).toBe("2026-12-03T05:15:00+05:45");
    expect(isoInZone(new Date("2026-12-02T23:30:00Z"), "UTC")).toBe("2026-12-02T23:30:00+00:00");
  });
});
