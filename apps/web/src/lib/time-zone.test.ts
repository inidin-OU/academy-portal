// Checks calendar arithmetic and conversions between UTC instants and local form values.
import { describe, expect, it } from "vitest";
import {
  addDaysToDay,
  civilNoon,
  dayIn,
  fromZonedInput,
  hoursEarlier,
  isZone,
  offsetMinutes,
  toZonedInput,
  viewerZone,
  zoneOptions,
  zonePlace,
} from "./time-zone";

// How far two zones are apart now, for the organisation's time zone card (portal ADR 0535), and the viewer's zone
// every date and time is shown in (addendum Z6): fixed instants only, never the real clock. The console keeps an
// exact copy of this test and of time-zone.ts (the copy guard, portal ADR 0568).

describe("time zones in the web app", () => {
  it("knows the offset of a zone at an instant, over a change of time", () => {
    expect(offsetMinutes("Europe/Paris", new Date("2026-12-02T12:00:00Z"))).toBe(60);
    expect(offsetMinutes("Europe/Paris", new Date("2026-07-01T12:00:00Z"))).toBe(120);
    expect(offsetMinutes("Asia/Kolkata", new Date("2026-12-02T12:00:00Z"))).toBe(330);
    expect(offsetMinutes("America/New_York", new Date("2026-12-02T12:00:00Z"))).toBe(-300);
  });

  it("says how many hours earlier the day begins in another zone", () => {
    const at = new Date("2026-12-02T12:00:00Z");
    expect(hoursEarlier("Europe/Paris", "America/New_York", at)).toBe(-6);
    expect(hoursEarlier("Europe/Paris", "Asia/Tokyo", at)).toBe(8);
    expect(hoursEarlier("Europe/Paris", "Asia/Kathmandu", at)).toBe(4.75);
    expect(hoursEarlier("Europe/Paris", "Europe/Paris", at)).toBe(0);
  });

  it("offers IANA names only, the device's among them", () => {
    const options = zoneOptions("Europe/Paris");
    expect(options).toContain("Europe/Paris");
    expect(options.some((z) => z.startsWith("Etc/"))).toBe(false);
  });

  it("shows times in the zone the person chose, else the device's; an unknown name falls back", () => {
    expect(viewerZone("Pacific/Auckland")).toBe("Pacific/Auckland");
    const device = viewerZone(null);
    expect(isZone(device)).toBe(true);
    expect(viewerZone("Mars/Olympus_Mons")).toBe(device);
    expect(isZone("CET-nonsense")).toBe(false);
  });

  it("names the day in a zone: the hour before midnight UTC is already tomorrow east of it", () => {
    const at = new Date("2026-12-02T23:30:00Z");
    expect(dayIn("UTC", at)).toBe("2026-12-02");
    expect(dayIn("Europe/Paris", at)).toBe("2026-12-03");
    expect(dayIn("Pacific/Kiritimati", new Date("2026-12-02T10:30:00Z"))).toBe("2026-12-03");
    expect(dayIn("Pacific/Pago_Pago", new Date("2026-12-02T10:30:00Z"))).toBe("2026-12-01");
    expect(dayIn("America/New_York", new Date("2026-12-03T04:59:59Z"))).toBe("2026-12-02");
  });

  it("counts calendar days without a zone, over months, years and a change of time", () => {
    expect(addDaysToDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDaysToDay("2026-03-28", 2)).toBe("2026-03-30");
    // A civil date is noon UTC of its day, formatted in UTC: the same day whatever the viewer's zone.
    expect(civilNoon("2026-03-15").toISOString()).toBe("2026-03-15T12:00:00.000Z");
    expect(dayIn("UTC", civilNoon("2026-03-15"))).toBe("2026-03-15");
  });

  it("reads a datetime-local input in the viewer's zone, not the browser's", () => {
    expect(fromZonedInput("2026-12-02T14:00", "Europe/Paris")).toBe("2026-12-02T13:00:00.000Z");
    expect(fromZonedInput("2026-12-02T14:00", "America/New_York")).toBe("2026-12-02T19:00:00.000Z");
    expect(fromZonedInput("2026-12-02T14:00", "Asia/Kolkata")).toBe("2026-12-02T08:30:00.000Z");
    expect(fromZonedInput("2026-12-03T00:30", "Pacific/Auckland")).toBe("2026-12-02T11:30:00.000Z");
    expect(fromZonedInput("", "Europe/Paris")).toBeNull();
    expect(toZonedInput("2026-12-02T13:00:00.000Z", "Europe/Paris")).toBe("2026-12-02T14:00");
    expect(toZonedInput("2026-12-02T23:30:00.000Z", "Europe/Paris")).toBe("2026-12-03T00:30");
    expect(toZonedInput(null, "Europe/Paris")).toBe("");
  });

  it("keeps the wall clock over the changes of time in Paris (29 March and 25 October 2026)", () => {
    expect(fromZonedInput("2026-03-28T18:00", "Europe/Paris")).toBe("2026-03-28T17:00:00.000Z");
    expect(fromZonedInput("2026-03-29T18:00", "Europe/Paris")).toBe("2026-03-29T16:00:00.000Z");
    // 02:30 on 29 March doesn't exist in Paris: moved on by the hour, to 03:30 summer time.
    expect(fromZonedInput("2026-03-29T02:30", "Europe/Paris")).toBe("2026-03-29T01:30:00.000Z");
    expect(toZonedInput(fromZonedInput("2026-03-29T02:30", "Europe/Paris"), "Europe/Paris")).toBe("2026-03-29T03:30");
    // 02:30 on 25 October happens twice: the first, still summer time.
    expect(fromZonedInput("2026-10-25T02:30", "Europe/Paris")).toBe("2026-10-25T00:30:00.000Z");
    expect(fromZonedInput("2026-10-25T18:00", "Europe/Paris")).toBe("2026-10-25T17:00:00.000Z");
  });

  it("names a zone by its place", () => {
    expect(zonePlace("America/New_York")).toBe("New York");
    expect(zonePlace("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zonePlace("UTC")).toBe("UTC");
  });
});
