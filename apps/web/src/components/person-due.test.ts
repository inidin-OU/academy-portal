import { expect, it } from "vitest";
import en from "@/lib/i18n/messages/en";
import { makeI18n } from "@/lib/i18n";
import { dueParts } from "./person-due";

// Another person's deadline in their zone, with the viewer's time beside it (ADR 0535 addendum Z6): fixed instants.
const viewer = (zone: string) => makeI18n("en", en, () => {}, { zone, setZone: () => {} });
// 24:00 on 15 March 2027 in New York (summer time, UTC-4): the deadline is the millisecond before 04:00Z on the 16th.
const NEW_YORK_DUE = "2027-03-16T03:59:59.999Z";

it("names the day in the person's zone and, from Paris, the viewer's time of their 24:00", () => {
  const i18n = viewer("Europe/Paris");
  const { day, note } = dueParts(i18n, NEW_YORK_DUE, "America/New_York");
  expect(day).toBe(i18n.formatIn("2027-03-15T12:00:00Z", "UTC", { dateStyle: "medium" }));
  expect(note).toBe(`24:00 in New York = ${i18n.dateTime("2027-03-16T04:00:00Z")} for you`);
});

it("says nothing more when the person's clock is the viewer's", () => {
  expect(dueParts(viewer("America/New_York"), NEW_YORK_DUE, "America/New_York").note).toBeNull();
  // Another name, the same clock at that moment.
  expect(dueParts(viewer("America/Toronto"), NEW_YORK_DUE, "America/New_York").note).toBeNull();
});

it("gives a deadline set as an instant at its own time", () => {
  const i18n = viewer("Europe/Paris");
  const { note } = dueParts(i18n, "2027-03-15T14:30:00Z", "Asia/Tokyo");
  expect(note).toBe(
    `${i18n.formatIn("2027-03-15T14:30:00Z", "Asia/Tokyo", { timeStyle: "short" })} in Tokyo = ${i18n.dateTime("2027-03-15T14:30:00Z")} for you`,
  );
});
