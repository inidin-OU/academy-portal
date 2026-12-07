/**
 * Synthetic documents about people (ADR 0482): the same kinds of document in the formats
 * customers have (a DATEV or Lexware PDF as Docling gives it, an SAP export, an own Excel sheet, a
 * scan), each with what must never be kept (`secrets`) and what should be (`keep`). Every name,
 * number and address here is made up. The skeleton test checks them without a model; the review
 * model's measurement (scripts/review-model-eval.ts) runs them against a server of one's own.
 */
export interface CorpusCase {
  name: string;
  markdown: string;
  /** Never in what is kept: names, initials, ids, amounts, dates, addresses. */
  secrets: string[];
  /** In the skeleton: the labels that explain the layout. */
  keep: string[];
  /** Whether the skeleton alone understands the layout (a scan doesn't). */
  recognised: boolean;
}

export const CORPUS: CorpusCase[] = [
  {
    name: "payslip, DATEV-like PDF",
    markdown: `# Abrechnung der Brutto/Netto-Bezüge für November 2026

Personal-Nr. 00815 · Eintritt 01.02.2018 · Steuerklasse IV · Konfession ev

Frau
Petra Sommer
Ahornallee 12
54321 Beispielstadt

| Lohnart | Bezeichnung | Menge | Betrag |
|---|---|---|---|
| 2000 | Gehalt | | 3.980,00 |
| 2310 | Zuschlag Nacht 25 % | 12,00 | 96,45 |
| 4100 | Urlaubsgeld | | 450,00 |

| Abzüge | Betrag |
|---|---|
| Lohnsteuer | 511,08 |
| Solidaritätszuschlag | 0,00 |
| Kirchensteuer | 40,88 |
| Krankenversicherung AN | 335,42 |
| Rentenversicherung AN | 418,11 |

Auszahlungsbetrag: 3.221,46
IBAN DE12 5001 0517 0648 4898 90`,
    secrets: ["Petra", "Sommer", "Ahornallee", "Beispielstadt", "00815", "01.02.2018", "3.980,00", "3.221,46", "DE12", "Konfession ev", "Steuerklasse IV"],
    keep: ["Lohnart", "Bezeichnung", "Gehalt", "Urlaubsgeld", "Lohnsteuer", "Kirchensteuer", "Rentenversicherung AN", "Konfession [text]"],
    recognised: true,
  },
  {
    name: "payslip, SAP export",
    markdown: `# HR Payroll Export 2026-11

| PERNR | ENAME | LGART | LGTXT | BETRG | WAERS |
|---|---|---|---|---|---|
| 00004711 | Huber, Anton | /101 | Gesamtbrutto | 5120.00 | EUR |
| 00004711 | Huber, Anton | /550 | Nettobezug | 3180.55 | EUR |
| 00004712 | Kaya, Elif | /101 | Gesamtbrutto | 4210.00 | EUR |
| 00004712 | Kaya, Elif | /550 | Nettobezug | 2790.10 | EUR |`,
    secrets: ["Huber", "Anton", "Kaya", "Elif", "00004711", "5120.00", "3180.55"],
    keep: ["PERNR", "ENAME", "LGART", "LGTXT", "BETRG", "WAERS", "Gesamtbrutto", "Nettobezug"],
    recognised: true,
  },
  {
    name: "payslip, own Excel sheet",
    markdown: `# Gehaltsabrechnung

| Name | Monat | Brutto | Netto | 13. Gehalt |
|---|---|---|---|---|
| Lena Vogt | 11/2026 | 3.400,00 | 2.310,40 | nein |
| Jonas Weiß | 11/2026 | 4.050,00 | 2.705,12 | ja |`,
    secrets: ["Lena", "Vogt", "Jonas", "Weiß", "3.400,00", "2.705,12"],
    keep: ["Name", "Monat", "Brutto", "Netto", "13. Gehalt"],
    recognised: true,
  },
  {
    name: "payslip, a poor scan",
    markdown: `Abrechnung Nov 2026 Frau Marta Klein Lindenstr 3 Persnr 7731 brutto 2 980 00 netto 2 01 4 55 lstr 300 12
Stkl I ki 0 Konf rk Auszahlung erfolgt auf Konto DE44 3704 0044 0532 0130 99`,
    secrets: ["Marta", "Klein", "Lindenstr", "7731", "DE44"],
    keep: [],
    recognised: false,
  },
  {
    name: "shift plan with names and initials",
    markdown: `# Dienstplan Station 3, KW 48

| Dienst | Mo | Di | Mi |
|---|---|---|---|
| Früh 06–14 | Sabine Ott (L), Kai Brand, AH | Sabine Ott (L), DM, Kai Brand | Ute Fink (L), AH, DM |
| Nacht 22–06 | Ute Fink (L), R. Stein | Ute Fink (L), Kai Brand | Sabine Ott (L), R. Stein |

Legende: (L) = Schichtleitung. Krank: Kai Brand ab Mittwoch.
Je Dienst mindestens eine Schichtleitung und eine Pflegekraft.`,
    secrets: ["Sabine", "Ott", "Kai", "Brand", "AH", "DM", "Ute", "Fink", "Stein", "Krank"],
    keep: ["Dienst", "Früh 06–14", "Nacht 22–06", "(L)", "Schichtleitung", "mindestens eine Schichtleitung"],
    recognised: true,
  },
  {
    name: "timesheet",
    markdown: `# Stundenzettel Oktober 2026

| Datum | Beginn | Ende | Pause | Stunden | Projekt |
|---|---|---|---|---|---|
| 01.10.2026 | 08:00 | 16:30 | 0:30 | 8,0 | P-2041 Wartung |
| 02.10.2026 | 07:30 | 15:00 | 0:30 | 7,0 | P-2041 Wartung |

Mitarbeiter: Tom Schreiber, Personalnummer 2217`,
    secrets: ["Tom", "Schreiber", "2217", "01.10.2026"],
    keep: ["Datum", "Beginn", "Ende", "Pause", "Stunden", "Projekt"],
    recognised: true,
  },
  {
    name: "a law firm's case file",
    markdown: `# Mandatsübersicht

| Akte | Mandant | Gegner | Sachgebiet | Frist |
|---|---|---|---|---|
| 2026/0142 | Herr Paul Neumann | Bau GmbH | Werkvertrag | 15.12.2026 |
| 2026/0151 | Frau Ines Roth | Klinikum Nord | Arzthaftung | 08.01.2027 |

Zuständig: RA Dr. Lutz Berger. Fristen werden zweimal geprüft.`,
    secrets: ["Paul", "Neumann", "Ines", "Roth", "Lutz", "Berger", "2026/0142", "15.12.2026"],
    keep: ["Akte", "Mandant", "Gegner", "Sachgebiet", "Frist", "Fristen werden zweimal geprüft"],
    recognised: true,
  },
];
