import { describe, expect, it } from "vitest";
import { datevSampleColumns, peopleColumnIndex, peopleDay } from "./index";

describe("people columns (ADR 0068)", () => {
  it("finds DATEV's German names loosely, with Name as the surname", () => {
    const header = [
      "Pers.-Nr.",
      "Vorname",
      "Name",
      "E-Mail Mitarbeiter",
      "Ausgeübte Tätigkeit",
      "BETRIEBSSTÄTTE",
      "Eintrittsdatum",
      "Austritt",
    ];
    const at = peopleColumnIndex(header, "datev");
    expect(
      ["employeeNumber", "firstName", "lastName", "email", "jobTitle", "location", "entryDate", "endDate"].map(at),
    ).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(at("name")).toBeUndefined();
    expect(at("department")).toBeUndefined();
    // The standard layout keeps "Name" as the full name and knows no German names.
    const std = peopleColumnIndex(header, "standard");
    expect(std("name")).toBe(2);
    expect(std("lastName")).toBeUndefined();
  });

  it("prefers a chosen column, then the more specific name", () => {
    const header = ["Familienname", "Name", "Kostenstelle", "email"];
    const at = peopleColumnIndex(header, "datev", { department: "kostenstelle" });
    expect(at("lastName")).toBe(0);
    expect(at("department")).toBe(2);
    expect(at("email")).toBe(3);
  });

  it("reads days with or without a time", () => {
    expect(peopleDay("1.4.2020")).toBe("2020-04-01");
    expect(peopleDay("01.04.2020 00:00:00")).toBe("2020-04-01");
    expect(peopleDay("2020-04-01T00:00:00Z")).toBe("2020-04-01");
    expect(peopleDay("April 2020")).toBeNull();
    expect(datevSampleColumns[0]).toBe("Personalnummer");
  });
});
