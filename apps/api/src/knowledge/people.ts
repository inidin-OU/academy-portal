import { IBAN, isPhoneField, isPhoneValue, replacePhones } from "../ai/phones.js";
import { currentRegion } from "../ai/region-scope.js";
import { CONTINUED, cellsOf } from "./chunks.js";

/**
 * Removing people from a document's passages (ADR 0466, narrowed by ADR 0471, ADR 0491). A document
 * that names people, or says something of a special category (GDPR Art. 9), keeps its subject matter
 * but loses the people, and only them:
 * - names become `[Person n]`: the same person, the same number, within one document. The list of
 *   who was who lives only in memory while the document is processed and is never kept. Only what
 *   looks like a name is taken for one: notes, descriptions and ids never are;
 * - e-mail addresses, IBANs, log-in names and phone numbers become their kind; phone numbers by the
 *   gateway's detector (ADR 0506), so a date or a code is no phone and a number after a code still is;
 * - a cell of a phone or fax column of any table is a phone number when it is one number;
 * - in a table column about people, a cell that is a name, an address, an e-mail address or a phone
 *   number is replaced; other cells there (notes, dates, ids) keep their text, and free-text columns
 *   are never columns about people;
 * - a passage of a special category is replaced as a whole (`dropPassage`).
 */

export interface Redactions {
  names: number;
  emails: number;
  phones: number;
  ibans: number;
  logins: number;
  cells: number;
  special: number;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const IS_EMAIL = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/;
/** A date, with or without a time: "2026-10-31", "31.10.2026 14:30", "10/31/2026". */
const DATE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}(?:[ T]\d{1,2}(?::\d{2}){0,2})?$/;
/** `DOMAIN\user` log-in names. */
const LOGIN = /\b[A-Z][A-Z0-9-]{1,14}\\\w[\w.-]*\w/g;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
/** A long row's "column: value" line (ADR 0471). */
const LABELLED = new RegExp(`^(.+?)(?: ${CONTINUED.replace(/[()]/g, "\\$&")})?: (.*)$`);
/** Placeholders this module writes, and the ones the gateway's masking leaves: never taken for names. */
const PLACEHOLDER = /^\[(?:Person \d+|email|phone|iban|login|removed)\]$/;
/** Shorter than this, a "name" is too likely a word. */
const MIN_NAME = 3;
/**
 * Names searched for in running text, at most: a column of a huge customer table is replaced cell by
 * cell anyway; beyond this its values keep their numbers there but aren't searched for elsewhere.
 */
const MAX_SEARCHED = 2000;

/** Columns of running text: what they say is the subject matter, never a person as a whole. */
const FREE_TEXT =
  /^(?:notiz(?:en)?|bemerkung(?:en)?|beschreibung|kommentar(?:e)?|anmerkung(?:en)?|hinweis(?:e)?|details?|text|info|inhalt|betreff|t[äa]tigkeit|ma[ßs]nahme(?:n)?|ergebnis|status|problem|l[öo]sung|fehlerbild|ursache|notes?|remarks?|comments?|description|summary|subject|activity|action|result|solution|cause)\b/i;
const BIRTH = /geburt|birth|born|\bdob\b/i;
const ADDRESS = /adresse|anschrift|address|stra[ßs]e|street|wohnort|\bplz\b|postcode|zip/i;
/** A word of a name: capitalised ("Müller", "O'Brien", "Jean-Luc", "Dr."), or a particle ("von", "de"). */
const NAME_WORD = /^\p{Lu}[\p{L}'’-]*\.?$/u;
const PARTICLE = /^(?:von|vom|van|der|den|de|di|da|du|del|della|la|le|zu|zur|ten|ter|y|af|al|bin|ibn)$/;
/** A user name: "max.mueller", "m_mueller", "mmueller01". */
const USER_NAME = /^(?:[a-z]+[._][a-z]+\d*|[a-z]{2,}\d{1,4})$/;

/** A company: a name followed by a legal form ("Müller GmbH"). Companies aren't people and stay. */
const COMPANY = String.raw`(?!\s*(?:GmbH|AG|KG|OHG|UG|SE|e\.\s?V\.|Ltd|Inc|LLC|PLC|OÜ|AS|SA|SAS|SARL|SRL|SpA|S\.p\.A\.|BV|NV|Oy|AB|&\s*Co)(?![\p{L}\p{N}]))`;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Endings of common nouns, mostly German ones, which capitalise every noun: "Ansprechpartnerliste",
 * "Lernschritte", "Eskalationsbeispiele" and "Organisationsübersicht" are words of the subject
 * matter, never names. Only long words are judged by their ending, so short surnames ("Jung",
 * "Lang") stay names.
 */
const NOUN_ENDING =
  /(?:ung|ungen|heit|heiten|keit|keiten|schaft|schaften|liste|listen|übersicht|übersichten|tabelle|tabellen|plan|pläne|ziel|ziele|schritt|schritte|nachweis|nachweise|budget|budgets|beispiel|beispiele|bericht|berichte|prozess|prozesse|vorlage|vorlagen|richtlinie|richtlinien|verzeichnis|verzeichnisse|tion|tionen|ität|itäten|ismus|anlage|anlagen|zeiten|fälle|regeln|daten|stelle|stellen|wege)$/u;
const NOUN_MIN = 8;
/** Whether a capitalised word is a common noun by its ending (see NOUN_ENDING). */
export const nounLike = (word: string) => word.length >= NOUN_MIN && NOUN_ENDING.test(word.toLowerCase());

/**
 * Whether a text can be a person's name: a few capitalised words, or a user name; never a note, an
 * id, or nouns only ("Ansprechpartnerliste", "Organisationsübersicht Ansprechpartnerliste"). A name
 * with one noun-like word stays one ("Anna Breitung").
 */
export function looksLikeName(text: string): boolean {
  const t = text.trim().replace(/\s+/g, " ");
  if (USER_NAME.test(t)) return true;
  if (t.length < MIN_NAME || t.length > 60 || /[\d:;,()/@[\]|!?"]/.test(t)) return false;
  const words = t.split(" ");
  const [first = ""] = words;
  return (
    words.length <= 5 &&
    words.every((w) => NAME_WORD.test(w) || PARTICLE.test(w)) &&
    NAME_WORD.test(first) &&
    !words.filter((w) => !PARTICLE.test(w)).every(nounLike)
  );
}

/**
 * Where each cell's text stands in a table row, as `cellsOf` reads it: what is replaced is that
 * text only, the row's bars and spaces stay as written (ADR 0507).
 */
export function cellRanges(row: string): [number, number][] {
  let from = row.length - row.trimStart().length;
  let to = row.trimEnd().length;
  if (row[from] === "|") from++;
  if (to > from && row[to - 1] === "|") to--;
  const ranges: [number, number][] = [];
  for (let at = from; ;) {
    const bar = row.indexOf("|", at);
    const stop = bar === -1 || bar >= to ? to : bar;
    let a = at;
    let b = stop;
    while (a < b && /\s/.test(row[a]!)) a++;
    while (b > a && /\s/.test(row[b - 1]!)) b--;
    ranges.push([a, b]);
    if (stop === to) return ranges;
    at = stop + 1;
  }
}

/** A row with some cells' text replaced in place. */
export function replaceCells(row: string, by: Map<number, string>): string {
  if (!by.size) return row;
  const ranges = cellRanges(row);
  let out = row;
  for (const [i, value] of [...by].sort((x, y) => y[0] - x[0])) {
    const range = ranges[i];
    if (range) out = out.slice(0, range[0]) + value + out.slice(range[1]);
  }
  return out;
}

export const emptyRedactions = (): Redactions => ({
  names: 0,
  emails: 0,
  phones: 0,
  ibans: 0,
  logins: 0,
  cells: 0,
  special: 0,
});

type Hit = { index: number; header: string };

export class PeopleRemover {
  readonly counts = emptyRedactions();
  private readonly numbers = new Map<string, number>();
  private readonly columns = new Set<string>();
  private readonly names = new Set<string>();
  private pattern: RegExp | null = null;

  /** The region numbers are read for; else the one of the work being done (ADR 0514). */
  private readonly region: string | undefined;

  constructor(opts: { names?: string[]; columns?: string[]; region?: string } = {}) {
    this.region = opts.region;
    this.addColumns(opts.columns ?? []);
    this.learn(opts.names ?? []);
  }

  /** Columns about people, as the analysis names them; free-text columns never are. */
  addColumns(columns: string[]): void {
    for (const c of columns.map((c) => c.replace(/[*_`]/g, "").trim()))
      if (c && !FREE_TEXT.test(c)) this.columns.add(c.toLowerCase());
  }

  /** More names, e.g. from passages the analysis didn't see or from a table's columns about people. */
  learn(names: string[]): void {
    const before = this.names.size;
    for (const raw of names) {
      const name = raw.trim().replace(/\s+/g, " ");
      if (!looksLikeName(name) || PLACEHOLDER.test(name) || this.names.has(name)) continue;
      const n = this.number(name);
      if (this.names.size >= MAX_SEARCHED) continue;
      this.names.add(name);
      // "Max Müller" also stands for "Müller" alone: a surname written on its own is the same person.
      const surname = name.split(" ").at(-1) ?? name;
      if (
        surname !== name &&
        surname.length >= MIN_NAME &&
        NAME_WORD.test(surname) &&
        !nounLike(surname) &&
        !this.names.has(surname)
      ) {
        this.names.add(surname);
        if (!this.numbers.has(surname.toLowerCase())) this.numbers.set(surname.toLowerCase(), n);
      }
    }
    if (this.names.size === before) return;
    // Longest first, so "Max Müller" is replaced before "Müller".
    const sorted = [...this.names].sort((a, b) => b.length - a.length);
    this.pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])(?:${sorted.map(escape).join("|")})(?![\\p{L}\\p{N}])${COMPANY}`,
      "gu",
    );
  }

  /** The names in a passage's columns about people, to learn before anything is replaced. */
  columnValues(text: string): string[] {
    const table = this.table(text);
    const values = table
      ? table.rows.flatMap((cells) => table.hit.map((h) => cells[h.index] ?? ""))
      : this.labelled(text).map((l) => l.value);
    return values.filter((v) => looksLikeName(v));
  }

  /** The passage without its people. */
  text(text: string): string {
    let out = this.cells(this.phoneColumns(text));
    out = this.replace(out, EMAIL, "[email]", "emails");
    out = this.replace(out, IBAN, "[iban]", "ibans");
    out = this.replace(out, LOGIN, "[login]", "logins");
    const phones = replacePhones(out, "[phone]", { region: this.region ?? currentRegion() });
    this.counts.phones += phones.count;
    out = phones.text;
    if (this.pattern)
      out = out.replace(this.pattern, (m) => {
        this.counts.names++;
        return `[Person ${this.number(m)}]`;
      });
    return out;
  }

  /** What stands for a passage of a special category: nothing of it stays. */
  dropPassage(): string {
    this.counts.special++;
    return "[removed]";
  }

  private number(name: string): number {
    const key = name.toLowerCase();
    let n = this.numbers.get(key);
    if (n === undefined) {
      n = new Set(this.numbers.values()).size + 1;
      this.numbers.set(key, n);
    }
    return n;
  }

  private replace(text: string, re: RegExp, by: string, kind: keyof Redactions): string {
    return text.replace(re, () => {
      this.counts[kind]++;
      return by;
    });
  }

  /** What a cell of a column about people becomes, or null when it keeps its text. */
  private cell(header: string, value: string): string | null {
    if (!value || PLACEHOLDER.test(value)) return null;
    if (IS_EMAIL.test(value)) return "[email]";
    if (ADDRESS.test(header)) return "[removed]";
    if (DATE.test(value)) return BIRTH.test(header) ? "[removed]" : null;
    if (
      isPhoneValue(value, { field: isPhoneField(header) ? "phone" : undefined, region: this.region ?? currentRegion() })
    )
      return "[phone]";
    if (looksLikeName(value)) return `[Person ${this.number(value)}]`;
    // Anything else (a note, an id, a number) is the subject matter: names in it go by the running-text rules.
    return null;
  }

  /** A passage that starts with a table header (every table passage does, ADR 0466) and its columns about people. */
  private table(text: string): { lines: string[]; hit: Hit[]; rows: string[][] } | null {
    if (!this.columns.size) return null;
    const lines = text.split("\n");
    const [head = "", rule = ""] = lines;
    if (lines.length < 2 || !TABLE_RULE.test(rule)) return null;
    const hit = cellsOf(head)
      .map((h, index) => ({ index, header: h.replace(/[*_`]/g, "") }))
      .filter((h) => this.columns.has(h.header.toLowerCase()));
    return hit.length ? { lines, hit, rows: lines.slice(2).map(cellsOf) } : null;
  }

  /** A long row's lines whose column is about people (ADR 0471). */
  private labelled(text: string): { line: number; header: string; prefix: string; value: string }[] {
    if (!this.columns.size) return [];
    return text.split("\n").flatMap((l, line) => {
      const [, label = "", value = ""] = LABELLED.exec(l) ?? [];
      const header = label.trim();
      if (!header || !this.columns.has(header.toLowerCase())) return [];
      return [{ line, header, prefix: l.slice(0, l.length - value.length), value }];
    });
  }

  /**
   * A table's phone and fax columns, whatever the analysis says about people: a cell there that is one
   * number is a phone number, also one written without "+" or a leading 0 (ADR 0506).
   */
  private phoneColumns(text: string): string {
    const lines = text.split("\n");
    const [head = "", rule = ""] = lines;
    if (lines.length < 3 || !TABLE_RULE.test(rule)) return text;
    const phone = cellsOf(head).flatMap((h, i) => (isPhoneField(h) ? [i] : []));
    if (!phone.length) return text;
    for (let r = 2; r < lines.length; r++) {
      const cells = cellsOf(lines[r]!);
      const by = new Map<number, string>();
      for (const i of phone) {
        const value = cells[i] ?? "";
        if (PLACEHOLDER.test(value) || !isPhoneValue(value, { field: "phone", region: this.region ?? currentRegion() }))
          continue;
        by.set(i, "[phone]");
        this.counts.phones++;
      }
      lines[r] = replaceCells(lines[r]!, by);
    }
    return lines.join("\n");
  }

  private cells(text: string): string {
    const table = this.table(text);
    if (!table) return this.labelledCells(text);
    const rows = table.rows.map((cells, r) => {
      const by = new Map<number, string>();
      for (const h of table.hit) {
        const value = this.cell(h.header, cells[h.index] ?? "");
        if (value === null) continue;
        this.counts.cells++;
        by.set(h.index, value);
      }
      return replaceCells(table.lines[r + 2]!, by);
    });
    return [table.lines[0], table.lines[1], ...rows].join("\n");
  }

  private labelledCells(text: string): string {
    const found = this.labelled(text);
    if (!found.length) return text;
    const lines = text.split("\n");
    for (const f of found) {
      const by = this.cell(f.header, f.value);
      if (by === null) continue;
      this.counts.cells++;
      lines[f.line] = `${f.prefix}${by}`;
    }
    return lines.join("\n");
  }

  /** Whether a text is one of the names learnt (as written, or its surname). */
  knows(text: string): boolean {
    return this.names.has(text.trim().replace(/\s+/g, " "));
  }

  /** The names learnt so far, as written: what a description built from this document may never repeat. */
  knownNames(): string[] {
    return [...this.names];
  }

  /** Starts counting anew: what the passages lose, not what the analysis' excerpt lost before. */
  resetCounts(): void {
    for (const k of Object.keys(this.counts) as (keyof Redactions)[]) this.counts[k] = 0;
  }
}
