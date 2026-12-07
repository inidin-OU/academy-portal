import { cellsOf } from "./chunks.js";
import { nounLike, type PeopleRemover } from "./people.js";

/**
 * The skeleton of a document about people (ADR 0479): what its layout says without any of its
 * values, so a model can explain how such a document is built and nothing about the person in it.
 * Values go by where they stand, not by being recognised:
 * - labels stay: table headers, field and row names, shift names, role marks like "(V)";
 * - every value becomes its kind: `[person]`, `[amount]`, `[date]`, `[number]`, `[id]`, `[address]`,
 *   `[initials]`, `[text]`;
 * - in a plan of people every name, initial or short form becomes `[person]` without a number, so
 *   nobody can be followed through the plan;
 * - a sentence about one person ("Krank: …", "Urlaub: …") goes as a whole.
 * Built without a model. The values it saw are kept in memory only, for the leak check of what the
 * model writes from it (`leaks`).
 */

const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const DATE = /\b\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})?(?!\d)|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g;
const AMOUNT = /(?<![\d.,])\d{1,3}(?:[.  ]\d{3})*,\d{2}(?![\d,])|(?<![\d.,])\d{1,3}(?:,\d{3})*\.\d{2}(?![\d.])/g;
/** Ids: social-security and tax-id shapes, digits mixed with letters, four or more digits in a row. */
const ID =
  /\b\d{2} ?\d{6} ?\p{Lu} ?\d{3}\b|\b\d{2,3}(?: \d{2,6}){2,}\b|\b(?=[\p{L}-]*\d)(?=[\d-]*\p{L})[\p{L}\d-]{3,}\b|\b\d{4,}\b/gu;
const DECIMAL = /(?<![\d.,])\d+,\d+(?![\d,])/g;
const STREET =
  /[\p{L}-]*(?:stra(?:ß|ss)e|str\.|weg|gasse|platz|allee|ring|damm|ufer|street|road|avenue)\s+\d+\s?[a-z]?(?![\p{L}\p{N}])/giu;
const POSTCODE = /\b\d{5}\s+\p{Lu}[\p{L}-]+/gu;
/** Two or three capitalised words in a row, not a company: a name in running text. */
const NAME_PAIR =
  /(?<![\p{L}\p{N}])\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?(?:\s+\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?){1,2}(?![\p{L}\p{N}])(?!\s*(?:GmbH|AG|KG|SE|UG|Ltd|Inc|LLC|OÜ|AS|SA|BV|NV))/gu;
/** Words that make a capitalised pair no name: openings, months, days. */
const NOT_NAME = new Set(
  (
    "Bei Der Die Das Den Dem Des Im In Am An Auf Aus Zum Zur Für Mit Nach Vor Ab Bis Wenn Bitte Alle Jede Jeder Je Pro Ein Eine " +
    "Einen Neue Neuer Erste Zweite Letzte Nächste The A On For With If Please All Each Every New First Last Next Le La Les Un Une " +
    "El Los Las Il Lo Gli Januar Februar März April Mai Juni Juli August September Oktober November Dezember January February " +
    "March May June July October December Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag Monday Tuesday Wednesday " +
    "Thursday Friday Saturday Sunday Halle Werk Abteilung Team Schicht Frühschicht Spätschicht Nachtschicht"
  ).split(" "),
);
/** A capitalised pair that is no name: with an opening word or a month, or of nouns only ("Prioritäten Eskalationsregeln"). */
const notAName = (pair: string) => {
  const words = pair.split(/\s+/);
  return words.some((w) => NOT_NAME.has(w)) || words.every(nounLike);
};
/** An item of a plan of people: a full name, "T. Berg", "Jana R.", initials ("MM"); one word only when known. */
const PERSON_ITEM =
  /^(?:\p{Lu}\p{Ll}+(?:[- ]\p{Lu}\p{Ll}+){1,2}|\p{Lu}\.\s?\p{Lu}\p{Ll}+|\p{Lu}\p{Ll}+\s\p{Lu}\.|\p{Lu}{2,3})$/u;
const MARK = /\s*\(([^()]{1,12})\)\s*$/;
/** Labels whose values are about the person, whatever the value looks like. */
const PERSONAL_LABEL =
  /name|geburt|birth|konfession|religion|steuerklasse|tax class|familienstand|marital|kinder|children|staatsangeh|national|geschlecht|gender|adresse|anschrift|address|telefon|phone|e-?mail|iban|bank|steuer-?id|tax id|sv-?nummer|sozialvers|social security|personalnummer|personal-?nr|employee (?:no|number)|mitarbeiter-?id|ausweis/i;
/** A personal label opening a line or a part of it, without a colon ("Konfession ev", "Steuerklasse IV"). */
const PERSONAL_START = new RegExp(`^((?:${PERSONAL_LABEL.source})[\\p{L}.-]*)\\s*[:.]?\\s+(\\S.*)$`, "iu");
/** Parts of a line set apart by middle dots or bars, as PDF headers have them ("Personal-Nr. 00815 · Eintritt …"). */
const PARTS = /\s+[·|•]\s+/;
/** Placeholders a person leaves: a sentence holding one goes as a whole (a contact's kind may stay: "IBAN [iban]"). */
const PERSONAL_MARK = /\[(?:person|Person \d+|address|initials)\]/;
/** A plan of people: at least this share of its value cells are lists of people. */
const GRID_SHARE = 0.5;
/** Rows kept per table; the rest of the same shape are counted. */
const ROWS_PER_TABLE = 40;

type Kind = "label" | "value" | "people";

export interface Skeleton {
  text: string;
  /** The layout was understood: tables, labelled lines or enough plain sentences. */
  recognised: boolean;
  /** What the document held that the description must never contain: digits, names, initials, streets. */
  secrets: Set<string>;
}

const unnumbered = (s: string) => s.replace(/\[Person \d+\]/g, "[person]");

export class SkeletonBuilder {
  private readonly out: string[] = [];
  private readonly secrets = new Set<string>();
  private readonly seen = new Map<string, number>();
  private tables = 0;
  private labelled = 0;
  private sentences = 0;
  private lastHeading = "";

  constructor(private readonly remover: PeopleRemover) {}

  /** One passage of the document, in order. */
  add(passage: { heading: string; text: string }): void {
    const heading = this.maskLabel(passage.heading);
    if (heading && heading !== this.lastHeading) {
      this.out.push(`## ${heading}`);
      this.lastHeading = heading;
    }
    const lines = passage.text.split("\n");
    const [head = "", rule = ""] = lines;
    if (lines.length > 1 && TABLE_RULE.test(rule)) this.table(cellsOf(head), lines.slice(2).map(cellsOf));
    else this.prose(passage.text);
  }

  result(maxChars: number): Skeleton {
    const lines = this.out.map((l) => {
      const n = this.seen.get(l) ?? 0;
      return n > 1 ? `${l} (×${n})` : l;
    });
    let text = lines.join("\n");
    if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n…`;
    return { text, recognised: this.tables > 0 || this.labelled >= 3 || this.sentences >= 5, secrets: this.secrets };
  }

  private table(header: string[], rows: string[][]): void {
    this.tables++;
    const labels = header.map((h) => this.maskLabel(h));
    const kinds = this.columnKinds(header, rows);
    const shape = `| ${labels.join(" | ")} |`;
    if (!this.out.includes(shape)) this.out.push(shape, `|${labels.map(() => "---").join("|")}|`);
    let kept = 0;
    for (const cells of rows) {
      const label = cells.find((_, i) => kinds[i] === "label") ?? "";
      const personal = PERSONAL_LABEL.test(label);
      const line = `| ${cells.map((c, i) => this.cell(c, kinds[i] ?? "value", personal && kinds[i] !== "label")).join(" | ")} |`;
      const n = this.seen.get(line);
      if (n !== undefined) this.seen.set(line, n + 1);
      else if (kept++ < ROWS_PER_TABLE) {
        this.seen.set(line, 1);
        this.out.push(line);
      }
    }
  }

  /** Each column: labels (kept), values (masked by kind), or people (in a plan: every item a person). */
  private columnKinds(header: string[], rows: string[][]): Kind[] {
    const grid = this.isGrid(rows);
    return header.map((h, i) => {
      if (i > 0 && grid) return "people";
      if (PERSONAL_LABEL.test(h)) return "value";
      const cells = rows.map((r) => r[i] ?? "").filter(Boolean);
      if (!cells.length) return "value";
      // A label may hold small numbers ("Früh 06–14", "13. Monatsgehalt"), never an id, amount or date.
      const labelish = cells.filter((c) => !/\d{4}|\d[.,]\d/.test(c) && !this.isPerson(c) && c.length <= 60).length;
      return labelish / cells.length >= 0.7 ? "label" : "value";
    });
  }

  /** A plan of people: most cells after the first column are lists of names, initials or short forms. */
  private isGrid(rows: string[][]): boolean {
    const cells = rows.flatMap((r) => r.slice(1)).filter(Boolean);
    if (!cells.length) return false;
    const lists = cells.filter((c) => {
      const items = itemsOf(c);
      return items.length > 0 && items.every((it) => this.isPerson(it.name));
    });
    return lists.length / cells.length >= GRID_SHARE;
  }

  private isPerson(text: string): boolean {
    const t = text.trim();
    return PERSON_ITEM.test(t) || this.remover.knows(t);
  }

  private cell(value: string, kind: Kind, personal: boolean): string {
    if (!value) return "";
    if (kind === "label" && !personal) {
      this.rememberDigits(value);
      return this.maskLabel(value);
    }
    this.remember(value);
    if (kind === "people")
      return itemsOf(value)
        .map(
          (it) => `${this.isPerson(it.name) ? "[person]" : this.maskLabel(it.name)}${it.mark ? ` (${it.mark})` : ""}`,
        )
        .join(", ");
    // Initials in a value cell are a value ("Steuerklasse III"); a name there is a person.
    return this.isPerson(value) && !/^\p{Lu}{2,3}$/u.test(value.trim()) ? "[person]" : typeOf(value);
  }

  private prose(text: string): void {
    for (const line of text.split("\n")) {
      const kept: string[] = [];
      for (const sentence of line.split(PARTS).flatMap((part) => part.split(/(?<=[.!?])\s+(?=\S)/))) {
        const s = this.sentence(sentence.trim());
        if (s) kept.push(s);
      }
      if (kept.length) this.out.push(kept.join(" "));
    }
  }

  /** A sentence masked, or null when it is about a person. "Label: value" keeps its label. */
  private sentence(sentence: string): string | null {
    // A personal label without a colon: its value goes, whatever it looks like.
    const p = PERSONAL_START.exec(sentence);
    if (p && !sentence.includes(":")) {
      const [, label = "", value = ""] = p;
      this.labelled++;
      this.remember(value);
      return `${this.maskLabel(label)} ${typeOf(value)}`;
    }
    const m = /^([^:]{2,60}):\s+(.+)$/.exec(sentence);
    if (m && !/\d{1,2}:\d{2}/.test(sentence)) {
      const [, label = "", value = ""] = m;
      this.labelled++;
      // The label is the document's own wording; only the value holds what the description may not repeat.
      this.rememberDigits(label);
      this.remember(value);
      const fact = PERSONAL_LABEL.test(label) || this.isPerson(value) || /^[\d\s.,:/%+-]+$/.test(value.trim());
      const masked = fact ? (this.isPerson(value) ? "[person]" : typeOf(value)) : this.maskProse(value);
      if (PERSONAL_MARK.test(masked)) return null;
      return `${this.maskLabel(label)}: ${masked}`;
    }
    this.remember(sentence);
    const masked = this.maskProse(sentence);
    if (!masked.trim() || PERSONAL_MARK.test(masked)) return null;
    this.sentences++;
    return masked;
  }

  /** A label: known names and every number shape out; capitalised words stay (they are the labels). */
  private maskLabel(text: string): string {
    return this.numbers(unnumbered(this.remover.text(text)));
  }

  /** Running text: as a label, and pairs of capitalised words (names) and addresses out too. */
  private maskProse(text: string): string {
    const out = this.maskLabel(text.replace(STREET, "[address]").replace(POSTCODE, "[address]"));
    return out.replace(NAME_PAIR, (m: string) => (notAName(m) ? m : "[person]"));
  }

  private numbers(text: string): string {
    return text.replace(DATE, "[date]").replace(AMOUNT, "[amount]").replace(ID, "[id]").replace(DECIMAL, "[number]");
  }

  /** The values of the original the description may never repeat. */
  private remember(text: string): void {
    this.rememberDigits(text);
    for (const m of text.matchAll(NAME_PAIR)) if (!notAName(m[0])) this.secrets.add(m[0].toLowerCase());
    for (const it of itemsOf(text)) if (/^\p{Lu}{2,3}$/u.test(it.name)) this.secrets.add(it.name);
    for (const m of text.matchAll(STREET)) this.secrets.add(m[0].toLowerCase());
    for (const name of this.remover.knownNames()) if (text.includes(name)) this.secrets.add(name.toLowerCase());
  }

  private rememberDigits(text: string): void {
    for (const m of text.matchAll(/\d[\d.,/\- ]*\d/g)) {
      const digits = m[0].replace(/\D/g, "");
      if (digits.length >= 4 && !/^20\d\d$/.test(digits)) this.secrets.add(digits);
    }
  }
}

/** A list cell's items ("Max Müller (V), Jana Roth, T. Berg"), each with its role mark. */
function itemsOf(cell: string): { name: string; mark: string | null }[] {
  return cell
    .split(/\s*[,;/]\s*|\s+(?:und|and|&)\s+/)
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw) => {
      const m = MARK.exec(raw);
      return { name: m ? raw.slice(0, m.index).trim() : raw, mark: m?.[1]?.trim() ?? null };
    });
}

/** A value as its kind. */
function typeOf(value: string): string {
  const v = value.trim();
  if (/@/.test(v)) return "[email]";
  if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$|^\d{4}-\d{2}-\d{2}/.test(v)) return "[date]";
  if (/^-?\d{1,3}(?:[.  ]\d{3})*,\d{2}$|^-?\d{1,3}(?:,\d{3})*\.\d{2}$/.test(v)) return "[amount]";
  if (/^\d+(?:[.,]\d+)?\s?%?$/.test(v)) return "[number]";
  if (/\d/.test(v)) return "[id]";
  if (/^\p{Lu}{2,3}$/u.test(v)) return "[initials]";
  return "[text]";
}

/** Whether a text holds these words as such, not inside a longer word ("Ali" isn't in "Qualität"). */
const holds = (text: string, words: string, flags = "iu") =>
  new RegExp(`(?<![\\p{L}\\p{N}])${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, flags).test(text);

/**
 * What of the original a description repeats: a run of four or more digits, a name, a pair of
 * names, initials or a street it held. Placeholders don't count. Empty: nothing leaked.
 *
 * `shown` is what the model read (the skeleton): a word it was shown there, such as a heading or a
 * label like "Ansprechpartnerliste", is the layout the description is about, not a value taken over.
 */
export function leaks(description: string, secrets: Set<string>, shown = ""): string[] {
  const text = description.replace(/\[[a-zA-Z ]+\d*\]/g, " ");
  const digits = [...text.matchAll(/\d[\d.,/\- ]*\d/g)].map((m) => m[0].replace(/\D/g, ""));
  const found = new Set<string>();
  for (const s of secrets) {
    if (/^\d+$/.test(s)) {
      if (digits.some((d) => d.includes(s))) found.add("digits");
    } else if (/^\p{Lu}{2,3}$/u.test(s)) {
      if (holds(text, s, "u") && !holds(shown, s, "u")) found.add("initials");
    } else if (holds(text, s) && !holds(shown, s)) found.add("names");
  }
  return [...found];
}
