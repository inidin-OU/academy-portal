import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { redact } from "../src/ai/gateway.js";
import { isPhoneField, isPhoneValue, phoneSpans, replacePhones } from "../src/ai/phones.js";
import { cellRanges, PeopleRemover } from "../src/knowledge/people.js";

type Case = { id: string; input: string; expected: string; region?: string; field?: "phone" };
const load = (name: string) =>
  (JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as { cases: Case[] }).cases;
/** Set A of the quality strategy: general cases (PII-01 to PII-03). */
const general = load("phone-cases-general.json");
/** Set C: the demo's regressions; passing them alone proves nothing general. */
const demo = load("phone-cases-demo-regression.json");

const mask = (c: Case, region = c.region) => replacePhones(c.input, "[phone]", { region, field: c.field }).text;

describe("phone numbers in general text (ADR 0507, set A)", () => {
  it.each(general)("$id: $input", (c) => {
    expect(mask(c)).toBe(c.expected);
  });

  it("says why a number is one", () => {
    const reasons = (t: string, opts: { field?: "phone"; region?: string } = {}) =>
      phoneSpans(t, opts).map((s) => s.reason);
    expect(reasons("Tel: 1234567")).toEqual(["label"]);
    expect(reasons("1234567", { field: "phone" })).toEqual(["field"]);
    expect(reasons("+1 212 456 7890")).toEqual(["international"]);
    expect(reasons("0151 2345 6789")).toEqual(["national"]);
    expect(reasons("612 345 678")).toEqual(["grouped"]);
    expect(reasons("612345678", { region: "ES" })).toEqual(["national"]);
    expect(reasons("612345678")).toEqual([]);
  });

  it("assumes no region: the same text is read alike without one, and an unknown region counts as none", () => {
    for (const c of general.filter((c) => !c.region)) expect(mask(c, "XX"), c.id).toBe(c.expected);
  });

  it("takes two numbers side by side apart, and an extension with its number", () => {
    expect(redact("0301234567 0307654321")).toBe("[phone] [phone]");
    expect(redact("030 1234 5678 0151 2345 6789")).toBe("[phone] [phone]");
    expect(redact("Tel: +49 30 1234567 Durchwahl 12, sonst 0151 2345 6789")).toBe("Tel: [phone], sonst [phone]");
  });

  it("needs a label for short numbers, and never takes amounts, decimals, counts or words for one", () => {
    for (const kept of [
      "Tel: 1234",
      "1234567",
      "Serie 12345678",
      "Umsatz 12.345.678 EUR",
      "0.12345678",
      "Schritte 1 2 3 4 5 6 7 8",
      "Hotel 0301234",
      "Telephonebook 1234567",
      "PhoneId 1234567",
    ])
      expect(redact(kept)).toBe(kept);
    expect(redact("Telefon-Nr.: 030 1234567, Phone no. +44 20 7946 0958")).toBe(
      "Telefon-Nr.: [phone], Phone no. [phone]",
    );
  });

  it("never joins a number across a line break", () => {
    expect(redact("Raum 0301234\n567890")).toBe("Raum 0301234\n567890");
    expect(redact("Raum 12\n0301234567")).toBe("Raum 12\n[phone]");
  });

  it("knows phone fields and their values", () => {
    for (const header of ["Telefon", "Tel.", "Fax-Nr.", "Mobile phone", "Telefonnummer", "Handy"])
      expect(isPhoneField(header)).toBe(true);
    for (const header of ["Hotel", "Telefonanlage", "Kunde", "Notiz"]) expect(isPhoneField(header)).toBe(false);
    expect(isPhoneValue("1234567", { field: "phone" })).toBe(true);
    expect(isPhoneValue("1234567")).toBe(false);
    expect(isPhoneValue("0301234567, 0307654321")).toBe(false);
  });

  it("stays fast on long runs of digits and long documents, with and without a region", () => {
    const start = performance.now();
    for (const region of [undefined, "DE"]) {
      replacePhones("0".repeat(100_000), "[phone]", { region });
      replacePhones("1 ".repeat(25_000), "[phone]", { region });
      replacePhones("12 34 ".repeat(10_000), "[phone]", { region });
      replacePhones("AB-CD-".repeat(10_000) + "1", "[phone]", { region });
      replacePhones("Kunde R2026-0201, Tel: 030 1234567, am 16.11.2026 08:20. ".repeat(2000), "[phone]", { region });
    }
    expect(performance.now() - start).toBeLessThan(4000);
  });
});

describe("the same content as a question, a table and a document (PII-04)", () => {
  const value = "+49 30 1234567";
  const prose = `Kunde AB-12, Telefon ${value}, Stand 16.11.2026.`;

  it("finds the number at the same place of the original text", () => {
    const [span] = phoneSpans(prose);
    expect(prose.slice(span!.start, span!.end)).toBe(value);
    expect(redact(prose)).toBe("Kunde AB-12, Telefon [phone], Stand 16.11.2026.");
    expect(new PeopleRemover().text(prose)).toBe(redact(prose));
  });

  it("changes a table only inside the cell, keeping its bars and spaces", () => {
    const table = `| Kunde |  Telefon   | Stand |\n|---|:---:|---|\n|  AB-12   |   ${value}  | 16.11.2026 |`;
    const out = new PeopleRemover().text(table);
    expect(out).toBe("| Kunde |  Telefon   | Stand |\n|---|:---:|---|\n|  AB-12   |   [phone]  | 16.11.2026 |");
    const row = table.split("\n")[2]!;
    const [, phone] = cellRanges(row);
    expect(row.slice(phone![0], phone![1])).toBe(value);
  });

  it("keeps a people column's row as written apart from the replaced cell", () => {
    const people = new PeopleRemover({ columns: ["Ansprechpartner"] });
    const table = "|Ticket|  Ansprechpartner |Notiz|\n|---|---|---|\n|R-1|  Max Müller |ruft an|";
    people.learn(people.columnValues(table));
    expect(people.text(table)).toBe("|Ticket|  Ansprechpartner |Notiz|\n|---|---|---|\n|R-1|  [Person 1] |ruft an|");
  });
});

describe("the demo's regressions (set C, TV-BUG-03-R1)", () => {
  it.each(demo)("$id: $input", (c) => {
    expect(mask(c)).toBe(c.expected);
  });

  it("read alike with the region of the demo organisation", () => {
    for (const c of demo.filter((c) => !c.region)) expect(mask(c, "DE"), c.id).toBe(c.expected);
  });

  it("follow other names for the same codes (META-01): no demo prefix is needed", () => {
    const rename: [string, string][] = [
      ["TV-GP-20261128-01", "QX-ZZ-19990101-07"],
      ["T2026-0160-E04", "R1999-0007-K11"],
      ["T2026-0201", "R1999-0007"],
      ["T-2026-0201", "R-1999-0007"],
      ["F-2026-0201", "G-1999-0007"],
    ];
    const swap = (t: string) => rename.reduce((s, [a, b]) => s.split(a).join(b), t);
    for (const c of demo) expect(mask({ ...c, input: swap(c.input) }), c.id).toBe(swap(c.expected));
  });

  it("are found alike in a question and a document", () => {
    for (const c of demo.filter((c) => !c.region && !c.field))
      expect(new PeopleRemover().text(c.input), c.id).toBe(redact(c.input));
  });
});
