import { expect, it } from "vitest";
import en from "./messages/en";
import { makeI18n } from "./index";

// The formatter shows instants in the viewer's zone and calendar days as that day everywhere (ADR 0535 addendum Z6).
// Fixed instants only; the expected texts come from Intl with the zone named, so a newer ICU changes both alike.
const i18n = (zone: string) => makeI18n("en", en, () => {}, { zone, setZone: () => {} });
const intl = (at: string, zone: string, options: Intl.DateTimeFormatOptions) =>
  new Date(at).toLocaleString("en", { ...options, timeZone: zone });

it("shows an instant in the viewer's zone: 23:30 UTC is the next day in Paris and Auckland", () => {
  const at = "2026-12-02T23:30:00Z";
  expect(i18n("Europe/Paris").dayOf(at)).toBe("2026-12-03");
  expect(i18n("America/New_York").dayOf(at)).toBe("2026-12-02");
  expect(i18n("Europe/Paris").date(at)).toBe(intl(at, "Europe/Paris", { dateStyle: "medium" }));
  expect(i18n("Europe/Paris").date(at)).not.toBe(i18n("America/New_York").date(at));
  expect(i18n("Pacific/Auckland").dateTime(at)).toBe(
    intl(at, "Pacific/Auckland", { dateStyle: "medium", timeStyle: "short" }),
  );
  expect(i18n("Asia/Kolkata").time(at)).toBe(intl(at, "Asia/Kolkata", { timeStyle: "short" }));
  expect(i18n("Europe/Paris").formatAt(at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })).toBe("00:30");
});

it("shows a calendar day as that day in every zone, through date() as well as day()", () => {
  const march15 = intl("2026-03-15T12:00:00Z", "UTC", { dateStyle: "medium" });
  for (const zone of ["America/Los_Angeles", "Pacific/Pago_Pago", "Pacific/Kiritimati", "Europe/Paris"]) {
    expect(i18n(zone).date("2026-03-15")).toBe(march15);
    expect(i18n(zone).day("2026-03-15")).toBe(march15);
  }
});

it("names the zone in use", () => {
  expect(i18n("Asia/Tokyo").zone).toBe("Asia/Tokyo");
});
