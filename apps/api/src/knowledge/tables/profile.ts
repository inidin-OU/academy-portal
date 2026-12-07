import { headerUnit } from "../calc/figures.js";
import { knownUnit } from "../calc/units.js";
import { PeopleRemover } from "../people.js";

/**
 * A sheet's profile (ADR 0473): its rows and, per column, what kind of values it holds, their range
 * and a few examples. It is the sheet's first passage, so the analysis reads it instead of the
 * first rows alone, and it keeps a vector when the rows don't. Examples lose e-mail
 * addresses, phone numbers, IBANs and log-in names, and a column whose name says it holds people
 * shows none at all. A column of numbers names its unit, from its header or its cells ("15%",
 * "12.5 EUR"), or says it has none, so nobody adds one (ADR 0542).
 */

const NUMBER = /^-?\d{1,15}(?:[.,]\d+)?$/;
/** A number with a unit after it, as the reader writes formatted cells ("15%", "12.5 EUR", "3 kg"). */
const WITH_UNIT = /^(-?\d{1,15}(?:[.,]\d+)?)\s?(\S.{0,11})$/;
const DATE = /^(\d{4}-\d{2}-\d{2})|^(\d{1,2})\.(\d{1,2})\.(\d{4})/;
/** Column names that say the column holds people, in the six languages in use. */
const PEOPLE =
  /\b(name|vorname|nachname|e-?mail|mail|phone|telefon|tel|mobil|handy|kontakt|contact|ansprechpartner\w*|person|nom|prénom|nombre|apellido|nome|cognome|nimi|isikukood|geburts\w*|birth\w*|iban|adresse|address|anschrift|login|user|benutzer)\b/i;

const EXAMPLES = 3;

interface Column {
  name: string;
  filled: number;
  numbers: number;
  dates: number;
  min: number | null;
  max: number | null;
  first: string | null;
  last: string | null;
  examples: string[];
  /** The units its numbers were written with. */
  units: Set<string>;
}

const isoOf = (v: string): string | null => {
  const m = DATE.exec(v);
  if (!m) return null;
  return m[1] ?? `${m[4]}-${m[3]!.padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
};

/** A value counted in its column: a date, a number (with the unit its cell writes) or text. */
function count(c: Column, v: string): void {
  const iso = isoOf(v);
  if (iso) {
    c.dates++;
    if (!c.first || iso < c.first) c.first = iso;
    if (!c.last || iso > c.last) c.last = iso;
    return;
  }
  const withUnit = WITH_UNIT.exec(v);
  const unit = withUnit ? knownUnit(withUnit[2] ?? "") : null;
  if (!NUMBER.test(v) && !unit) return;
  c.numbers++;
  if (unit) c.units.add(unit.written);
  const n = Number((unit && withUnit ? (withUnit[1] ?? v) : v).replace(",", "."));
  c.min = c.min === null ? n : Math.min(c.min, n);
  c.max = c.max === null ? n : Math.max(c.max, n);
}

/** A number column's unit as the profile says it: from its header or its cells, else that it has none. */
function unitText(c: Column): string {
  const header = headerUnit(c.name);
  const units = header ? [header.written] : [...c.units];
  if (!units.length) return " (no unit given)";
  return ` (${units.slice(0, 3).join(", ")})`;
}

export class SheetProfile {
  rows = 0;
  private readonly columns: Column[];
  private readonly cleaner: PeopleRemover;

  constructor(
    readonly sheet: string,
    header: string[],
    /** The organisation's region for reading numbers (ADR 0514); the reader runs apart, so it is passed on. */
    region?: string,
  ) {
    this.cleaner = new PeopleRemover({ region });
    this.columns = header.map((name) => ({
      name,
      filled: 0,
      numbers: 0,
      dates: 0,
      min: null,
      max: null,
      first: null,
      last: null,
      examples: [],
      units: new Set<string>(),
    }));
  }

  /** The columns' names once the header is known (it can span rows, ADR 0542). */
  rename(header: string[]): void {
    for (const [i, name] of header.entries()) {
      if (this.columns[i]) this.columns[i].name = name;
      else this.columns.push({ ...this.blank(), name });
    }
  }

  private blank(): Column {
    return {
      name: "",
      filled: 0,
      numbers: 0,
      dates: 0,
      min: null,
      max: null,
      first: null,
      last: null,
      examples: [],
      units: new Set(),
    };
  }

  /** A row; `front`: one of the first rows, which come last (ADR 0542) and lead the examples. */
  add(cells: string[], front = false): void {
    this.rows++;
    for (const [i, c] of this.columns.entries()) {
      const v = (cells[i] ?? "").trim();
      if (!v) continue;
      c.filled++;
      count(c, v);
      if (c.examples.includes(v) || v.length > 60) continue;
      if (front) c.examples = [v, ...c.examples].slice(0, EXAMPLES);
      else if (c.examples.length < EXAMPLES) c.examples.push(v);
    }
  }

  /** The profile as text, for its passage. */
  text(): string {
    const lines = [`${this.rows.toLocaleString("en")} rows, ${this.columns.length} columns.`, ""];
    for (const c of this.columns) {
      if (!c.filled) {
        lines.push(`- ${c.name}: empty`);
        continue;
      }
      const kind =
        c.dates >= c.filled * 0.9
          ? `date, ${c.first} to ${c.last}`
          : c.numbers >= c.filled * 0.9
            ? `number${unitText(c)}, ${c.min} to ${c.max}`
            : "text";
      const people = PEOPLE.test(c.name);
      const examples = people ? "" : `; e.g. ${c.examples.map((e) => `"${this.cleaner.text(e)}"`).join(", ")}`;
      const filled = c.filled < this.rows ? `, ${c.filled.toLocaleString("en")} filled` : "";
      lines.push(`- ${c.name}: ${kind}${filled}${kind === "text" ? examples : ""}`);
    }
    return lines.join("\n");
  }
}
