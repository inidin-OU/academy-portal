import { describe, expect, it } from "vitest";
import { roles } from "@academy/contracts";
import { detectDelimiter, normaliseRole, parseCsv, readPeople, toCsv } from "./csv";
import en from "./i18n/messages/en";
import de from "./i18n/messages/de";
import fr from "./i18n/messages/fr";
import es from "./i18n/messages/es";
import it_ from "./i18n/messages/it";

const BOM = String.fromCharCode(0xfeff);

describe("parseCsv", () => {
  it("splits simple rows", () => {
    expect(parseCsv("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quotes, doubled quotes and separators inside quotes", () => {
    expect(parseCsv('name,note\n"Smith, Alex","said ""hi"""\n')).toEqual([
      ["name", "note"],
      ["Smith, Alex", 'said "hi"'],
    ]);
  });

  it("keeps line breaks inside quoted fields", () => {
    expect(parseCsv('a,b\n"line 1\r\nline 2",x')).toEqual([
      ["a", "b"],
      ["line 1\r\nline 2", "x"],
    ]);
  });

  it("handles CRLF, lone CR, a byte-order mark and blank lines", () => {
    expect(parseCsv(`${BOM}a;b\r\n1;2\r\n\r\n3;4\r5;6\r\n`)).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
      ["5", "6"],
    ]);
  });

  it("treats a quote in the middle of a field as a plain character", () => {
    expect(parseCsv('a,b\n5" screen,x')).toEqual([
      ["a", "b"],
      ['5" screen', "x"],
    ]);
  });

  it("ignores spaces before an opening quote", () => {
    expect(parseCsv('a, "b, c"')).toEqual([["a", "b, c"]]);
  });

  it("keeps empty fields", () => {
    expect(parseCsv("a,,c\n,,x")).toEqual([
      ["a", "", "c"],
      ["", "", "x"],
    ]);
  });
});

describe("detectDelimiter", () => {
  it("guesses the separator from the first line", () => {
    expect(detectDelimiter("name,email\nx;y;z;w")).toBe(",");
    expect(detectDelimiter("Name;E-Mail;Rolle\n")).toBe(";");
    expect(detectDelimiter("name\temail\n")).toBe("\t");
    expect(detectDelimiter('"Smith, Alex";a@b.c')).toBe(";");
    expect(detectDelimiter("single")).toBe(",");
  });
});

describe("readPeople", () => {
  it("finds columns by their names in any order", () => {
    const sheet = readPeople("Role,Email,Name\nteacher,ada@example.com,Ada Lovelace\n");
    expect(sheet.header).toBe(true);
    expect(sheet.rows).toEqual([{ name: "Ada Lovelace", email: "ada@example.com", role: "trainer" }]);
    expect(sheet.lines).toEqual([2]);
  });

  it("understands German, French, Spanish and Italian column names", () => {
    expect(readPeople("Name;E-Mail-Adresse;Rolle\nMax Muster;max@example.de;Lehrkraft").rows).toEqual([
      { name: "Max Muster", email: "max@example.de", role: "trainer" },
    ]);
    expect(readPeople("Nom;Courriel;Rôle\nMarie Curie;marie@example.fr;élève").rows).toEqual([
      { name: "Marie Curie", email: "marie@example.fr", role: "student" },
    ]);
    expect(readPeople("Nombre,Correo electrónico,Rol\nAna,ana@example.es,Administrador").rows).toEqual([
      { name: "Ana", email: "ana@example.es", role: "org_admin" },
    ]);
    expect(readPeople("Nome\tEmail\tRuolo\nLuca\tluca@example.it\tStudente").rows).toEqual([
      { name: "Luca", email: "luca@example.it", role: "student" },
    ]);
  });

  it("joins first and last name columns", () => {
    expect(readPeople("Vorname;Nachname;E-Mail\nMax;Muster;max@example.de").rows[0]!.name).toBe("Max Muster");
    expect(readPeople("Prénom;Nom;Courriel\nMarie;Curie;m@example.fr").rows[0]!.name).toBe("Marie Curie");
    expect(readPeople("Nome,Cognome,Email\nMario,Rossi,m@example.it").rows[0]!.name).toBe("Mario Rossi");
  });

  it("assumes name, email, role without recognisable column names", () => {
    const sheet = readPeople("Ada,ada@example.com,admin\nBob,bob@example.com\n");
    expect(sheet.header).toBe(false);
    expect(sheet.rows).toEqual([
      { name: "Ada", email: "ada@example.com", role: "org_admin" },
      { name: "Bob", email: "bob@example.com" },
    ]);
    expect(sheet.lines).toEqual([1, 2]);
  });

  it("skips empty rows but keeps the spreadsheet line numbers", () => {
    const sheet = readPeople("name,email\n,\nAda,ada@example.com\n");
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.lines).toEqual([3]);
    expect(readPeople('name,email\r\n"Ada\r\nL.",ada@example.com\r\nBob,bob@example.com').lines).toEqual([2, 4]);
  });

  it("returns nothing for an empty file", () => {
    expect(readPeople("").rows).toEqual([]);
    expect(readPeople(BOM).rows).toEqual([]);
  });
});

describe("normaliseRole", () => {
  it("maps role names in five languages and keeps unknown text", () => {
    expect(normaliseRole("Teacher")).toBe("trainer");
    expect(normaliseRole(" LERNENDE ")).toBe("student");
    expect(normaliseRole("Formatrice")).toBe("trainer");
    expect(normaliseRole("Amministratore")).toBe("org_admin");
    expect(normaliseRole("Trainer + Mentor")).toBe("trainer;mentor");
    expect(normaliseRole("")).toBeUndefined();
    expect(normaliseRole("boss")).toBe("boss");
  });
});

describe("toCsv", () => {
  it("keeps cells from being read as formulas, numbers as they are", () => {
    const text = toCsv([['=HYPERLINK("x")', "+1+1", "-2+3", "@SUM(A1)", "\tx", "-12.50", "42", "Ann"]]);
    expect(parseCsv(text)).toEqual([
      ['\'=HYPERLINK("x")', "'+1+1", "'-2+3", "'@SUM(A1)", "'\tx", "-12.50", "42", "Ann"],
    ]);
  });
  it("quotes where needed and reads back the same", () => {
    const rows = [
      ["name", "note"],
      ['Smith; "Al"', "a,b"],
    ];
    const text = toCsv(rows, ";");
    expect(text.startsWith(BOM)).toBe(true);
    expect(parseCsv(text)).toEqual(rows);
  });

  it("produces a template every language's import understands", () => {
    for (const m of [en, de, fr, es, it_]) {
      const h = m.admin.import.columns;
      for (const role of roles) {
        const text = toCsv([
          [h.name, h.email, h.role],
          [m.admin.import.exampleName, "alex@example.com", m.common.roles[role]],
        ]);
        const sheet = readPeople(text);
        expect(sheet.header).toBe(true);
        expect(sheet.rows).toEqual([{ name: m.admin.import.exampleName, email: "alex@example.com", role }]);
      }
    }
  });
});
