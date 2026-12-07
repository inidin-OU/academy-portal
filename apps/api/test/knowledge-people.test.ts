import { describe, expect, it } from "vitest";
import { splitText } from "../src/ai/split-text.js";
import { splitMarkdown, splitTable } from "../src/knowledge/chunks.js";
import { PeopleRemover, looksLikeName } from "../src/knowledge/people.js";
import { peopleVerdict, type PeopleFindings } from "../src/knowledge/people-pass.js";

/** A service log like the CSV that lost 230 of its 232 rows (ADR 0466). */
function serviceLog(rows: number): string {
  const lines = ["| Ereignis | Anlage | Datum | Beschreibung |", "|---|---|---|---|"];
  for (let i = 1; i <= rows; i++) {
    const n = String(Math.ceil(i / 4)).padStart(4, "0");
    lines.push(
      `| T2026-${n}-E${String(((i - 1) % 4) + 1).padStart(2, "0")} | A-${100 + (i % 7)} | 2026-10-${String((i % 28) + 1).padStart(2, "0")} | Filter gewechselt, Druck 4,2 bar |`,
    );
  }
  return lines.join("\n");
}

describe("passages (ADR 0466)", () => {
  it("keep every row of a long table, each passage under the table's header", () => {
    const passages = splitMarkdown(`# Serviceereignisse Oktober 2026\n\n${serviceLog(640)}`);
    expect(passages.length).toBeGreaterThan(10);
    const rows = passages.flatMap((p) => p.text.split("\n").slice(2));
    expect(rows).toHaveLength(640);
    expect(rows.at(-1)).toContain("T2026-0160-E04");
    for (const p of passages) {
      expect(p.heading).toBe("Serviceereignisse Oktober 2026");
      expect(p.text.startsWith("| Ereignis | Anlage | Datum | Beschreibung |\n|---|---|---|---|\n")).toBe(true);
      expect(p.text.length).toBeLessThanOrEqual(1800);
    }
  });

  it("give a row too long for one passage as labelled lines, every part led by its key (ADR 0471)", () => {
    const notes = `offener Auftrag aus diesem Vorgang ${"Pumpe geprüft, Dichtung getauscht ".repeat(80).trim()}`;
    const long = `| T2026-0160 | A-104 | ${notes} | 2026-10-31 |`;
    const parts = splitTable(["| Ticket | Anlage | Notiz | Abschluss |", "|---|---|---|---|", long]);
    expect(parts.length).toBeGreaterThan(1);
    expect((parts[0] ?? "").startsWith("Ticket: T2026-0160\nAnlage: A-104\nNotiz: offener Auftrag")).toBe(true);
    for (const p of parts.slice(1)) expect(p.startsWith("Ticket: T2026-0160 (continued)\n")).toBe(true);
    // A note cut in two says so, under its own column's name; the last column keeps its name too.
    expect(parts.slice(1).some((p) => p.includes("\nNotiz (continued): "))).toBe(true);
    expect(parts.at(-1)).toContain("Abschluss: 2026-10-31");
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(1800);
    const told = parts
      .flatMap((p) => p.split("\n").slice(1))
      .filter((l) => l.startsWith("Notiz"))
      .map((l) => l.replace(/^Notiz(?: \(continued\))?: /, ""))
      .join(" ");
    expect(told).toBe(notes);
  });

  it("split prose without sentence ends at lines and spaces, never cutting text off", () => {
    const list = Array.from({ length: 300 }, (_, i) => `Punkt ${i} ohne Satzende`).join("\n");
    const word = "x".repeat(2500);
    for (const text of [list, word, `.5 kg Fett ${word}`]) {
      const pieces = splitText(text);
      for (const p of pieces) expect(p.length).toBeLessThanOrEqual(900);
      expect(pieces.join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
    }
  });

  it("keep prose around a table as prose", () => {
    const passages = splitMarkdown("# Anlagen\n\nVorwort zur Liste.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nNachwort.");
    expect(passages.map((p) => p.text)).toEqual(["Vorwort zur Liste.", "| A | B |\n|---|---|\n| 1 | 2 |", "Nachwort."]);
  });
});

describe("removing people (ADR 0466)", () => {
  it("gives each person one number, keeps companies, and counts what it replaced", () => {
    const r = new PeopleRemover({ names: ["Max Müller", "Erika Weber"], columns: ["Ansprechpartner"] });
    const table =
      "| Anlage | Kunde | Ansprechpartner |\n|---|---|---|\n| A-100 | Müller GmbH | Max Müller |\n| A-200 | Beispiel AG | Jana Roth |";
    r.learn(r.columnValues(table));
    const cleaned = r.text(table);
    expect(cleaned).toContain("| A-100 | Müller GmbH | [Person 1] |");
    expect(cleaned).toContain("| A-200 | Beispiel AG | [Person 3] |");
    const prose = r.text(
      "Herr Müller (max.mueller@example.com, +49 170 1234567) und Erika Weber; Jana Roth vertritt. IBAN DE89 3704 0044 0532 0130 00, Anmeldung ACME\\mmueller.",
    );
    expect(prose).toBe(
      "Herr [Person 1] ([email], [phone]) und [Person 2]; [Person 3] vertritt. IBAN [iban], Anmeldung [login].",
    );
    expect(r.counts).toMatchObject({ names: 3, cells: 2, emails: 1, phones: 1, ibans: 1, logins: 1 });
  });

  it("keeps notes, dates and ids, even when the analysis takes a notes column or a phrase for people (ADR 0471)", () => {
    // What an over-eager model gives: a notes column and a date column as about people, a note as a name.
    const r = new PeopleRemover({
      names: ["Max Müller", "Filter gewechselt", "Druck ok", "E025", "2026-10-31"],
      columns: ["Ansprechpartner", "Notiz", "Abschluss", "Mitarbeiter-ID"],
    });
    const table =
      "| Ticket | Ansprechpartner | Notiz | Abschluss | Mitarbeiter-ID |\n|---|---|---|---|---|\n" +
      "| T2026-0160 | Max Müller | Filter gewechselt, Druck ok | 2026-10-31 14:30 | E025 |\n" +
      "| T2026-0161 | jana.roth | Rückruf Herr Müller, 0170 1234567 | 31.10.2026 | E026 |";
    r.learn(r.columnValues(table));
    expect(r.text(table)).toBe(
      "| Ticket | Ansprechpartner | Notiz | Abschluss | Mitarbeiter-ID |\n|---|---|---|---|---|\n" +
        "| T2026-0160 | [Person 1] | Filter gewechselt, Druck ok | 2026-10-31 14:30 | E025 |\n" +
        "| T2026-0161 | [Person 2] | Rückruf Herr [Person 1], [phone] | 31.10.2026 | E026 |",
    );
    expect(r.counts).toMatchObject({ cells: 2, names: 1, phones: 1 });
    expect(r.text("Abgeschlossen am 2026-10-31 14:30 und am 05.10.2026, Auftrag 0004711, Serie 12345678.")).toBe(
      "Abgeschlossen am 2026-10-31 14:30 und am 05.10.2026, Auftrag 0004711, Serie 12345678.",
    );
  });

  it("replaces the people in a long row's labelled lines too", () => {
    const r = new PeopleRemover({ columns: ["Ansprechpartner"] });
    const part =
      "Ticket: T2026-0160 (continued)\nAnsprechpartner: Erika Weber\nNotiz (continued): Erika Weber ruft zurück";
    r.learn(r.columnValues(part));
    expect(r.text(part)).toBe(
      "Ticket: T2026-0160 (continued)\nAnsprechpartner: [Person 1]\nNotiz (continued): [Person 1] ruft zurück",
    );
  });

  it("never takes common nouns for names, nor their last word for a surname (test of 27.11.)", () => {
    // What the local finder or a people column offered in the demo: words of the subject matter.
    for (const word of ["Ansprechpartnerliste", "Lernschritte", "Eskalationsbeispiele", "Organisationsübersicht"])
      expect(looksLikeName(word)).toBe(false);
    expect(looksLikeName("Organisationsübersicht Ansprechpartnerliste")).toBe(false);
    // People stay names, also with a surname that ends like a noun, and short surnames.
    expect(looksLikeName("Anna Breitung")).toBe(true);
    expect(looksLikeName("Timo")).toBe(true);
    expect(looksLikeName("Jung")).toBe(true);
    const r = new PeopleRemover({
      names: ["Organisationsübersicht Ansprechpartnerliste", "Lernschritte", "Anna Breitung", "Max Müller"],
    });
    expect(
      r.text(
        "Die Organisationsübersicht und die Ansprechpartnerliste eignen sich; Lernschritte, Anna Breitung und Müller.",
      ),
    ).toBe(
      "Die Organisationsübersicht und die Ansprechpartnerliste eignen sich; Lernschritte, [Person 1] und [Person 2].",
    );
  });

  it("matches names as written, not words inside others", () => {
    const r = new PeopleRemover({ names: ["Anna Koch"] });
    expect(r.text("Anna Koch kocht; Koch ruft an. Die Kochanleitung bleibt.")).toBe(
      "[Person 1] kocht; [Person 1] ruft an. Die Kochanleitung bleibt.",
    );
  });

  it("leaves out documents about people, removes mentions, sure or not, and special categories (ADR 0491)", () => {
    const base: PeopleFindings = {
      people: "mentions",
      peopleCertain: true,
      specialCategories: false,
      sensitivity: "internal",
      names: [],
      personalColumns: [],
    };
    expect(peopleVerdict({ ...base, people: "about_people" })).toEqual({ aboutPeople: true, remove: false });
    expect(peopleVerdict({ ...base, sensitivity: "personal" })).toEqual({ aboutPeople: true, remove: false });
    expect(peopleVerdict({ ...base, peopleCertain: false })).toEqual({ aboutPeople: false, remove: true });
    expect(peopleVerdict({ ...base, specialCategories: true })).toEqual({ aboutPeople: false, remove: true });
    // A sure mention (the test of 27.11.: "Timo" in a service process) loses its people too.
    expect(peopleVerdict(base)).toEqual({ aboutPeople: false, remove: true });
    expect(peopleVerdict({ ...base, people: "none" })).toEqual({ aboutPeople: false, remove: false });
  });
});

describe("the local name finder (ADR 0470)", () => {
  it("posts passages with its key, in requests that fit, and gives each passage its names", async () => {
    const { createServer } = await import("node:http");
    const { LocalNameFinder, REQUEST_CHARS } = await import("../src/knowledge/names.js");
    const seen: { key: string | undefined; language: string; texts: number; chars: number }[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString("utf8")));
      req.on("end", () => {
        const { language, texts } = JSON.parse(body) as { language: string; texts: string[] };
        seen.push({
          key: req.headers["x-api-key"] as string | undefined,
          language,
          texts: texts.length,
          chars: texts.join("").length,
        });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ names: texts.map((t) => (t.includes("Ida Holm") ? ["Ida Holm"] : [])) }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = (server.address() as { port: number }).port;
      const finder = new LocalNameFinder({ url: `http://127.0.0.1:${port}`, apiKey: "secret" });
      const long = `${"Wartung ".repeat(60_000)}Ida Holm prüft.`;
      const found = await finder.find("de", ["Frau Ida Holm ruft an.", "Nichts.", long]);
      expect(found).toEqual([["Ida Holm"], [], ["Ida Holm"]]);
      expect(seen.every((s) => s.key === "secret" && s.language === "de")).toBe(true);
      expect(seen.length).toBeGreaterThan(1);
      for (const s of seen) expect(s.chars).toBeLessThanOrEqual(REQUEST_CHARS);
      for (const s of seen) expect(s.texts).toBeLessThanOrEqual(100);
      expect(seen.reduce((n, s) => n + s.chars, 0)).toBe(["Frau Ida Holm ruft an.", "Nichts.", long].join("").length);
    } finally {
      server.close();
    }
  });
});
