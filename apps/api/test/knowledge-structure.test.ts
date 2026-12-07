import { describe, expect, it } from "vitest";
import { splitMarkdown } from "../src/knowledge/chunks.js";
import { PeopleRemover } from "../src/knowledge/people.js";
import { SkeletonBuilder, leaks } from "../src/knowledge/skeleton.js";
import { passagesOf } from "../src/knowledge/structure-pass.js";

/** Synthetic documents about people (ADR 0479): a payslip and a shift plan, as Docling gives them. */
const PAYSLIP = `# Entgeltabrechnung November 2026

Firma Beispiel GmbH, Industriestr. 4, 12345 Musterstadt

Herrn
Max Müller
Lindenweg 7
12345 Musterstadt

| Feld | Wert |
|---|---|
| Personalnummer | 004711 |
| Geburtsdatum | 14.03.1981 |
| Steuer-ID | 12 345 678 901 |
| SV-Nummer | 12 140381 M 123 |
| Steuerklasse | III |
| Konfession | rk |
| Kinderfreibeträge | 1,5 |
| Eintritt | 01.04.2019 |
| Kostenstelle | 4100 Instandhaltung |

| Lohnart | Bezeichnung | Betrag |
|---|---|---|
| 1000 | Grundgehalt | 4.312,50 |
| 1200 | Schichtzulage | 210,00 |
| 1300 | 13. Monatsgehalt (anteilig) | 359,38 |
| | Gesamtbrutto | 4.881,88 |
| | Lohnsteuer | 612,33 |
| | Kirchensteuer | 48,99 |
| | Netto | 3.155,07 |

Auszahlung auf IBAN DE89 3704 0044 0532 0130 00.`;

const SHIFTS = `# Einsatzplanung KW 47 2026 – Halle 1

| Schicht | Mo | Di | Mi | Do | Fr |
|---|---|---|---|---|---|
| Früh 06–14 | Max Müller (V), Jana Roth, T. Berg | Max Müller (V), Jana Roth, Ole Kim | Erika Weber (V), Jana Roth, Ole Kim | Erika Weber (V), MM, OK | Max Müller (V), JR, Ole Kim |
| Spät 14–22 | Erika Weber (V), Ole Kim, Sven Lund | Erika Weber (V), T. Berg, Sven Lund | Max Müller (V), T. Berg, Sven Lund | Max Müller (V), Sven Lund, Jana R. | Erika Weber (V), Sven Lund, T. Berg |

Legende: (V) = Schichtverantwortung. Urlaub: Ole Kim (Fr). Krank: Sven Lund ab 21.11.
Mindestbesetzung je Schicht: 1 Schichtverantwortliche/r + 2 Mitarbeitende. Kontakt Planung: planung@example.com, 0170 1234567.`;

function skeletonOf(markdown: string, names: string[] = []) {
  const remover = new PeopleRemover({ names });
  const builder = new SkeletonBuilder(remover);
  for (const p of splitMarkdown(markdown)) builder.add(p);
  return builder.result(12_000);
}

describe("the skeleton of a document about people (ADR 0479)", () => {
  it("keeps a payslip's labels and none of its values, whatever the finder knew", () => {
    // Not even the name was found beforehand: the skeleton goes by where values stand.
    const s = skeletonOf(PAYSLIP);
    expect(s.recognised).toBe(true);
    for (const label of ["Personalnummer", "Steuer-ID", "SV-Nummer", "Konfession", "Steuerklasse", "Grundgehalt"])
      expect(s.text).toContain(label);
    for (const label of ["13. Monatsgehalt (anteilig)", "Gesamtbrutto", "Lohnsteuer", "Netto", "Auszahlung auf IBAN"])
      expect(s.text).toContain(label);
    for (const value of ["Max", "Müller", "Lindenweg", "Musterstadt", "004711", "14.03.1981", "678", "140381"])
      expect(s.text).not.toContain(value);
    for (const value of ["| rk |", "III", "4.312,50", "3.155,07", "DE89", "01.04.2019", "4100"])
      expect(s.text).not.toContain(value);
    expect(s.text).toContain("| Konfession | [text] |");
    expect(s.text).toContain("| [number] | Grundgehalt | [amount] |");
  });

  it("keeps a plan's shifts, roles and stated rules, and nobody in it", () => {
    const s = skeletonOf(SHIFTS, ["Max Müller", "Erika Weber"]);
    expect(s.recognised).toBe(true);
    expect(s.text).toContain("| Früh 06–14 | [person] (V), [person], [person] |");
    expect(s.text).toContain("Legende: (V) = Schichtverantwortung.");
    expect(s.text).toContain("Mindestbesetzung je Schicht: 1 Schichtverantwortliche/r + 2 Mitarbeitende.");
    // Initials and names the finder didn't know, absences and contacts: all gone.
    for (const value of ["MM", "JR", "OK", "Ole", "Kim", "Sven", "Jana", "Berg", "Urlaub", "Krank", "planung@", "0170"])
      expect(s.text).not.toContain(value);
  });

  it("doesn't understand plain sentences about a person and keeps none of them", () => {
    const s = skeletonOf("# Entgeltabrechnung\n\nDas Gehalt von Max Müller beträgt viel.", ["Max Müller"]);
    expect(s.recognised).toBe(false);
    expect(s.text).not.toContain("Müller");
  });

  it("finds a description that repeats a value of the original", () => {
    const s = skeletonOf(SHIFTS, ["Max Müller"]);
    expect(leaks("Je Schicht eine Person mit Verantwortung (V) und zwei weitere.", s.secrets)).toEqual([]);
    expect(leaks("Montags führt Max Müller die Frühschicht.", s.secrets)).toEqual(["names"]);
    expect(leaks("Eingetragen sind auch MM und OK.", s.secrets)).toEqual(["initials"]);
    const p = skeletonOf(PAYSLIP);
    expect(leaks("Die Personalnummer (z. B. 004711) steht oben.", p.secrets)).toEqual(["digits"]);
    expect(leaks("Oben stehen [id] und [date], dann die Lohnarten.", p.secrets)).toEqual([]);
  });

  it("counts whole words only, and nothing the model was shown in the skeleton (test of 27.11.)", () => {
    // A short first name is no leak inside an ordinary word.
    expect(leaks("Die Qualität der Übergabe zählt.", new Set(["ali", "berg"]))).toEqual([]);
    expect(leaks("Ali übernimmt die Übergabe.", new Set(["ali"]))).toEqual(["names"]);
    // A word of the layout, read in the skeleton, is what the description is about.
    const secrets = new Set(["ansprechpartnerliste", "IT"]);
    const shown = "## Ansprechpartnerliste\n| Bereich | Name |\n| IT | [person] |";
    expect(leaks("Die Ansprechpartnerliste nennt je Bereich (etwa IT) eine Person.", secrets, shown)).toEqual([]);
    expect(leaks("Die Ansprechpartnerliste nennt je Bereich eine Person.", secrets)).toEqual(["names"]);
  });

  it("turns a description into passages: summary, sections, stated rules, what is only observed", () => {
    const passages = passagesOf(
      {
        title: "Schichtplan – Aufbau",
        summary: "Der Plan zeigt je Tag zwei Schichten.",
        sections: [{ heading: "Schichten", text: "Früh 06–14 und Spät 14–22." }],
        rules: ["Je Schicht mindestens eine verantwortliche Person und zwei Mitarbeitende."],
        patterns: ["Je Schicht sind drei Personen eingetragen."],
      },
      "de",
    );
    expect(passages.map((p) => p.heading)).toEqual([
      "Schichtplan – Aufbau",
      "Schichtplan – Aufbau › Schichten",
      "Schichtplan – Aufbau › Ausdrückliche Regeln (von der KI gelesen, nicht bestätigt)",
      "Schichtplan – Aufbau › Was der Aufbau zeigt (beobachtet)",
    ]);
  });
});
