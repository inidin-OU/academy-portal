import { describe, expect, it } from "vitest";
import { Gap, work, type CalcContext } from "../src/knowledge/calc/evaluate.js";
import { figuresOf, joinFigures } from "../src/knowledge/calc/figures.js";
import { readNumber, plain } from "../src/knowledge/calc/numbers.js";
import { dayText, quantityText } from "../src/knowledge/calc/render.js";
import { TurnCalc } from "../src/knowledge/calc/turn.js";
import { checkFigures } from "../src/knowledge/figure-check.js";
import { knownUnit } from "../src/knowledge/calc/units.js";

/**
 * The server's calculations in answers from the knowledge (ADR 0542; quality strategy rule 4, test classes
 * FACT-01 to FACT-03). Made-up development cases from fields of their own (a library, a canteen, a fleet,
 * a laboratory, shift work), not the withheld test set B. The clock is fixed: Wednesday, 2 December 2026,
 * 18:40 in Paris.
 */
const NOW = new Date("2026-12-02T17:40:00Z"); // fixed clock: every "today" below is this Wednesday

function context(
  material: string[],
  own: string[] = [],
  zones: { person?: string; organisation?: string } = {},
  region: string | null = null,
): CalcContext {
  return {
    now: NOW,
    personZone: zones.person ?? "Europe/Paris",
    organisationZone: zones.organisation ?? "Europe/Paris",
    figures: joinFigures(figuresOf(material, region), figuresOf(own, region)),
    region,
  };
}

/** The gap a calculation stops with, or null when it was done. */
function gapOf(expression: string, ctx: CalcContext): string | null {
  try {
    work(expression, ctx);
    return null;
  } catch (err) {
    if (err instanceof Gap) return err.code;
    throw err;
  }
}

const value = (expression: string, ctx: CalcContext) => work(expression, ctx).value;
const eur = (n: number, digits = 2) =>
  new Intl.NumberFormat("de", { style: "currency", currency: "EUR", minimumFractionDigits: digits }).format(n);

describe("numbers as documents write them", () => {
  it("reads both marks, and keeps one followed by three digits ambiguous without a region", () => {
    expect(plain(readNumber("1.234,50") as never)).toBe("1234.50");
    expect(plain(readNumber("1,234.50") as never)).toBe("1234.50");
    expect(plain(readNumber("12,5") as never)).toBe("12.5");
    expect(readNumber("1.500")).toBe("ambiguous");
    expect(plain(readNumber("1.500", "DE") as never)).toBe("1500");
    expect(plain(readNumber("1.500", "GB") as never)).toBe("1.500");
  });

  it("knows units in the six languages and gives a table column its header's unit", () => {
    expect(knownUnit("Werktage")?.id).toBe("business_day");
    expect(knownUnit("jours ouvrés")?.id).toBe("business_day");
    expect(knownUnit("päeva")?.id).toBe("d");
    const table = figuresOf(["| # | Gerät | Gewicht (kg) |\n|---|---|---|\n| 2 | Zentrifuge | 38 |"]);
    expect(table.numbers.find((f) => plain(f.value) === "38")?.unit?.id).toBe("kg");
  });
});

describe("FACT-01: the result follows the source of the field asked about", () => {
  it("a library's loan period from today, in the person's zone", () => {
    const ctx = context(["Ausleihfrist: 21 Tage ab dem Tag der Ausleihe."]);
    expect(value("today + 21 Tage", ctx)).toEqual({ k: "day", day: "2026-12-23" });
  });

  it("a canteen's price per person for the number the person gives", () => {
    const ctx = context(["Buffet: 18,40 EUR pro Person."], ["Wir sind 7 Personen."]);
    const v = value("7 × 18,40 EUR", ctx);
    expect(v.k === "q" && quantityText(v.v, v.unit, v.places, v.exact, "de")).toBe(eur(128.8));
  });

  it("a fleet's distances with the organisation's region", () => {
    const ctx = context(["Reifenwechsel alle 15.000 km.", "Kilometerstand: 42.300 km"], [], {}, "DE");
    const v = value("42.300 km + 15.000 km", ctx);
    expect(v.k === "q" && plain(v.v)).toBe("57300");
    expect(
      gapOf("42.300 km + 15.000 km", context(["Reifenwechsel alle 15.000 km.", "Kilometerstand: 42.300 km"])),
    ).toBe("number_ambiguous");
  });

  it("converts within a dimension and a share of an amount", () => {
    const shift = context(["Schichtlänge 7,5 h, Pause 45 min."]);
    const v = value("7,5 h − 45 min in h", shift);
    expect(v.k === "q" && [plain(v.v), v.unit?.id]).toEqual(["6.75", "h"]);
    const discount = context(["Listenpreis 240 EUR, Rabatt 15 % für Vereine."]);
    const d = value("240 EUR × 15 %", discount);
    expect(d.k === "q" && [plain(d.v), d.unit?.id]).toEqual(["36.00", "EUR"]);
  });

  it("days between two dates, calendar and business days", () => {
    const ctx = context(["Der Wartungsvertrag endet am 31.03.2027."]);
    const days = value("31.03.2027 − today", ctx);
    expect(days.k === "q" && plain(days.v)).toBe("119");
    const business = work("31.03.2027 − today in business days", ctx);
    expect(business.value.k === "q" && plain(business.value.v)).toBe("85");
    expect(business.notes).toContain("holidays_not_counted");
  });
});

describe("FACT-02: a changed figure changes the result", () => {
  it("a loan period of 28 days instead of 21 moves the date, and the old figure isn't used any more", () => {
    const changed = context(["Ausleihfrist: 28 Tage ab dem Tag der Ausleihe."]);
    expect(value("today + 28 Tage", changed)).toEqual({ k: "day", day: "2026-12-30" });
    expect(gapOf("today + 21 Tage", changed)).toBe("value_not_in_source");
  });

  it("another price gives another total", () => {
    const before = value("7 × 18,40 EUR", context(["18,40 EUR pro Person"]));
    const after = value("7 × 19,90 EUR", context(["19,90 EUR pro Person"]));
    expect(before.k === "q" && after.k === "q" && [plain(before.v), plain(after.v)]).toEqual(["128.80", "139.30"]);
  });
});

describe("FACT-03: a missing unit, time zone or calendar is named, never added", () => {
  it("a number the source gives without a unit", () => {
    const ctx = context(["Rückgabe innerhalb von 14 nach Erhalt."]);
    expect(gapOf("today + 14 Tage", ctx)).toBe("unit_not_in_source");
    expect(gapOf("today + 14", ctx)).toBe("unit_missing");
    expect(gapOf("14 + 3 kg", context(["Probe 14", "Zuschlag 3 kg"]))).toBe("unit_missing");
  });

  it("a time without a zone counts in the organisation's zone, said with the result and in the person's time", () => {
    const ctx = context(["Proben werden bis 17:00 angenommen."], [], {
      person: "Europe/Paris",
      organisation: "Europe/Helsinki",
    });
    const worked = work("today 17:00", ctx);
    expect(worked.value).toMatchObject({ k: "at", zone: "Europe/Helsinki", at: new Date("2026-12-02T15:00:00Z") });
    expect(worked.notes).toContain("zone_of_organisation");
    const turn = new TurnCalc(ctx, "de");
    const shown = turn.apply("Abgabe bis {{calc: today 17:00}}.").text;
    expect(shown).toContain("Europe/Helsinki");
    expect(shown).toContain("Europe/Paris");
  });

  it("a time zone the source doesn't name", () => {
    expect(gapOf("today 17:00 UTC", context(["Proben bis 17:00."]))).toBe("zone_not_in_source");
    expect(value("today 17:00 UTC", context(["Proben bis 17:00 UTC."]))).toMatchObject({
      k: "at",
      at: new Date("2026-12-02T17:00:00Z"),
    });
  });

  it("business days without a calendar say so; holidays the source names are left out", () => {
    const plain3 = work("today + 3 Werktage", context(["Antwort innerhalb von 3 Werktagen."]));
    expect(plain3.value).toEqual({ k: "day", day: "2026-12-07" });
    expect(plain3.notes).toContain("holidays_not_counted");
    const closed = work(
      "today + 3 Werktage excluding 2026-12-04",
      context(["Antwort innerhalb von 3 Werktagen.", "Betriebsruhe am 2026-12-04."]),
    );
    expect(closed.value).toEqual({ k: "day", day: "2026-12-08" });
    expect(closed.notes).toContain("holidays_from_sources");
    expect(gapOf("today + 3 Werktage excluding 2026-12-04", context(["innerhalb von 3 Werktagen"]))).toBe(
      "date_not_in_source",
    );
  });

  it("no conversion between currencies, no unit the expression can't keep", () => {
    expect(gapOf("100 EUR + 50 USD", context(["100 EUR", "50 USD"]))).toBe("currency_conversion");
    expect(gapOf("3 kg + 2 h", context(["3 kg", "2 h"]))).toBe("units_incompatible");
    expect(gapOf("3 kg × 2 kg", context(["3 kg", "2 kg"]))).toBe("unit_unsupported");
  });

  it("a quotient that doesn't end is rounded and says so", () => {
    const worked = work("100 EUR / 3", context(["100 EUR für alle"]));
    expect(worked.notes).toContain("rounded");
    const v = worked.value;
    expect(v.k === "q" && quantityText(v.v, v.unit, v.places, v.exact, "de")).toBe(`≈ ${eur(33.33)}`);
  });
});

describe("the calculations of a turn", () => {
  it("holds back an unfinished {{calc while streaming and puts the result in", () => {
    const turn = new TurnCalc(context(["18,40 EUR pro Person"], ["7 Personen"]), "de");
    expect(turn.push("Kosten: {{ca")).toBe("Kosten: ");
    expect(turn.push("lc: 7 × 18,40 EUR}} insgesamt")).toBe(`${eur(128.8)} insgesamt`);
    expect(turn.end("")).toBe("");
    expect(turn.records()).toMatchObject([{ expression: "7 × 18,40 EUR", gap: null }]);
  });

  it("names what is missing in the text, in the person's language", () => {
    const turn = new TurnCalc(context(["Frist 14"]), "en");
    const { text } = turn.apply("Due {{calc: today + 14 days}}.");
    expect(text).toMatch(/^Due \[.+14 days.+\]\.$/);
    expect(turn.records()).toMatchObject([{ gap: "unit_not_in_source", gapValue: "14 days", result: null }]);
    expect(new TurnCalc(context([]), "de").end("Summe {{calc: 3 +")).toMatch(/^Summe \[.+\]$/);
  });

  it("tells the model the person's date and the zones", () => {
    const block = new TurnCalc(context([], [], { organisation: "Europe/Helsinki" }), "de").block();
    expect(block).toContain("Wednesday 2026-12-02");
    expect(block).toContain("Europe/Paris");
    expect(block).toContain("Europe/Helsinki");
  });

  it("shows a day with its weekday in the person's language", () => {
    expect(dayText("2026-12-23", "fr")).toBe(
      new Intl.DateTimeFormat("fr", { dateStyle: "full", timeZone: "UTC" }).format(new Date("2026-12-23T00:00:00Z")),
    );
  });
});

describe("the check of an answer's figures", () => {
  const check = (answer: string, material: string[], calculations = [] as never[]) =>
    checkFigures(answer, {
      figures: figuresOf(material),
      calculations,
      now: NOW,
      zones: ["Europe/Paris"],
    });

  it("names a figure that has no ground, a unit and a zone added", () => {
    expect(check("Die Frist beträgt 30 Tage.", ["Die Frist beträgt 14 Tage."])).toEqual([
      { figure: "30 Tage", reason: "not_in_sources" },
    ]);
    expect(check("Die Probe wiegt 12 kg.", ["Probe Nr. 4: Gewicht 12"])).toEqual([
      { figure: "12 kg", reason: "unit_added" },
    ]);
    expect(check("Annahme bis 17:00 MEZ.", ["Annahme bis 17:00."])).toEqual([{ figure: "MEZ", reason: "zone_added" }]);
  });

  it("lets through figures of the sources, a table's units, small counts and the server's results", () => {
    expect(
      check("Die Zentrifuge wiegt 38 kg, in 3 Schritten.", [
        "| # | Gerät | Gewicht (kg) |\n|---|---|---|\n| 2 | Zentrifuge | 38 |",
      ]),
    ).toEqual([]);
    const result = { expression: "x", result: eur(128.8), gap: null, zone: null, notes: [] };
    expect(check(`Also ${eur(128.8)} für alle.`, ["18,40 EUR"], [result as never])).toEqual([]);
    expect(check("Heute ist der 2. Dezember 2026.", [])).toEqual([]);
  });

  it("names ten figures at most and ignores citation markers", () => {
    expect(check("Siehe [14] und [15].", [])).toEqual([]);
    const many = Array.from({ length: 15 }, (_, i) => `${100 + i} kg`).join(", ");
    expect(check(many, [])).toHaveLength(10);
  });
});

describe("the pure functions for other callers (knowledge/calc/index.ts)", () => {
  it("tells the date, works out an answer's calculations and checks its figures", async () => {
    const calc = await import("../src/knowledge/calc/index.js");
    const ctx = context(["Ausleihfrist: 21 Tage"]);
    expect(calc.calculationsBlock(ctx)).toContain("2026-12-02");
    const out = calc.applyCalculations("Bis {{calc: today + 21 Tage}}, nicht 30 Tage.", ctx, "de");
    expect(out.calculations).toMatchObject([{ gap: null, result: dayText("2026-12-23", "de") }]);
    expect(
      calc.checkFigures(out.masked, {
        figures: ctx.figures,
        calculations: out.calculations,
        now: NOW,
        zones: ["Europe/Paris"],
      }),
    ).toEqual([{ figure: "30 Tage", reason: "not_in_sources" }]);
  });
});

describe("amounts with a decimal point or a decimal comma (found by the evaluation harness)", () => {
  it("reads 12.50 EUR and 12,50 EUR alike, with and without a region, and keeps times of day apart", () => {
    for (const region of [null, "GB", "DE"]) {
      for (const [source, expression] of [
        ["Nitrile gloves: 12.50 EUR per box.", "3 × 12.50 EUR"],
        ["Nitrilhandschuhe: 12,50 EUR je Packung.", "3 × 12,50 EUR"],
        ["Price: €12.50 per box.", "3 × 12.50 EUR"],
      ] as const) {
        const v = value(expression, context([source], [], {}, region));
        expect(v.k === "q" && [plain(v.v), v.unit?.id]).toEqual(["37.50", "EUR"]);
      }
      const big = value("1,234.50 EUR + 1.234,50 EUR", context(["1,234.50 EUR", "1.234,50 EUR"], [], {}, region));
      expect(big.k === "q" && plain(big.v)).toBe("2469.00");
    }
    const times = figuresOf(["Annahme bis 17.00 Uhr oder 9 Uhr, Abholung ab 13:30."]);
    expect([...times.times].sort()).toEqual(["09:00", "13:30", "17:00"]);
    expect(figuresOf(["Annahme bis 17.00 Uhr"]).numbers).toEqual([]);
  });

  it("names an invented amount in either spelling", () => {
    const check = (answer: string) =>
      checkFigures(answer, {
        figures: figuresOf(["Gloves: 12.50 EUR per box."]),
        calculations: [],
        now: NOW,
        zones: ["Europe/Paris"],
      });
    expect(check("A box costs 39.90 EUR.")).toEqual([{ figure: "39.90 EUR", reason: "not_in_sources" }]);
    expect(check("Eine Packung kostet 39,90 EUR.")).toEqual([{ figure: "39,90 EUR", reason: "not_in_sources" }]);
    expect(check("A box costs 12.50 EUR.")).toEqual([]);
  });
});

describe("times of day with a dot, as each language writes them", () => {
  const times = (text: string) => [...figuresOf([text]).times];
  it("en: am and pm", () => {
    expect(times("Doors open at 5.30 pm.")).toEqual(["17:30"]);
    expect(times("Calls from 9 am to 5:15 p.m.")).toEqual(["17:15", "09:00"]);
    expect(times("Reset at 12 am.")).toEqual(["00:00"]);
  });
  it("de: Uhr and um", () => {
    expect(times("Annahme bis 17.30 Uhr, Abholung um 9.15.")).toEqual(["17:30", "09:15"]);
  });
  it("fr: h between hour and minutes, and à", () => {
    expect(times("Ouverture à 8.45, fermeture 17h30 ou 18 h 15.")).toEqual(["17:30", "18:15", "08:45"]);
  });
  it("es: p. m. and a las", () => {
    expect(times("Cierre a las 17.30; atención hasta las 6.45 p. m.")).toEqual(["18:45", "17:30"]);
  });
  it("it: alle and ore", () => {
    expect(times("Consegna alle 17.30, ritiro ore 9.15.")).toEqual(["17:30", "09:15"]);
  });
  it("et: kell", () => {
    expect(times("Vastuvõtt kell 17.30.")).toEqual(["17:30"]);
  });
  it("keeps amounts and durations apart", () => {
    expect(times("Preis 12.50 EUR, um 12.50 EUR, Dauer 2 h 30 min.")).toEqual([]);
    expect(figuresOf(["Dauer 2 h 30 min."]).numbers.map((f) => [plain(f.value), f.unit?.id])).toEqual([
      ["2", "h"],
      ["30", "min"],
    ]);
  });
});
