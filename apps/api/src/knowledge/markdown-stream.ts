import { createHash, type Hash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cutLine, splitText } from "../ai/split-text.js";
import { locationOf, type KnowledgeLocation } from "./read-gaps.js";

/**
 * Markdown read in blocks, never whole (ADR 0472): lines from a file at a byte offset, the content
 * hash as it goes, and passages cut along the outline exactly as `splitMarkdown` cuts them, with a
 * state small enough to be a checkpoint.
 */

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const IMAGE = /^\s*(<!--\s*image\s*-->|!\[[^\]]*\]\([^)]*\))\s*$/i;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
/** A section's prose or a table's rows are cut into passages once this much waits (at a line). */
const BLOCK_CHARS = 64 * 1024;
/** How long a table passage grows: its header comes again in each one, so it reads on its own. */
const TABLE_CHARS = 1800;

export interface Passage {
  /** The headings above the passage, outermost first ("Travel › Expenses"). */
  heading: string;
  text: string;
  /** False: found by the full-text search only, no vector (rows of a big sheet, ADR 0473). */
  vector?: boolean;
  /** Where it stands in the original, as far as the format says (ADR 0511). */
  location?: KnowledgeLocation;
}

/** The line before a section whose passages get no vector (written by the table reader). */
export const FULLTEXT_ONLY = "<!-- academy:fulltext-only -->";

/**
 * The first and last row of a passage of a table whose first column is "#" (the table reader's row
 * numbers, as numbered in the sheet: ADR 0511); a long row's part starts with "#: 17".
 */
function rowsOf(text: string): [number, number] | null {
  const lines = text.split("\n");
  const part = /^#: (\d+)/.exec(lines[0] ?? "")?.[1];
  if (part) return [Number(part), Number(part)];
  const first = /^\|\s*(\d+)\s*\|/.exec(lines[2] ?? "")?.[1];
  const last = /^\|\s*(\d+)\s*\|/.exec(lines.at(-1) ?? "")?.[1];
  return first && last ? [Number(first), Number(last)] : null;
}

/** The rows in a heading: "› 1201–1250". */
const rowRange = (rows: [number, number] | null) =>
  rows ? ` › ${rows[0] === rows[1] ? rows[0] : `${rows[0]}–${rows[1]}`}` : "";

/** Marks the parts of a long row after its first: they continue the row and the column named. */
export const CONTINUED = "(continued)";

/** The cells of a Markdown table row. */
export const cellsOf = (row: string) =>
  row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

/**
 * A row too long for one passage (ADR 0471), as "column: value" lines rather than a table row, so
 * no part reads as a value of the first column: every part starts with the row's first cell (its
 * key, e.g. the ticket), later parts marked as continued, and a value cut in two names its column
 * again, marked the same way.
 */
export function splitLongRow(columns: string[], row: string, max = TABLE_CHARS): string[] {
  const cells = cellsOf(row);
  const label = (i: number) => columns[i] || `#${i + 1}`;
  const key = cutLine(`${label(0)}: ${cells[0] ?? ""}`, Math.floor(max / 3))[0] ?? "";
  const lead = (part: number) => (part ? `${key} ${CONTINUED}` : key);
  const room = max - key.length - CONTINUED.length - 2;
  const lines: string[] = [];
  cells.forEach((value, i) => {
    if (i === 0 || !value) return;
    const first = `${label(i)}: `;
    const next = `${label(i)} ${CONTINUED}: `;
    cutLine(value, room - next.length).forEach((piece, j) => lines.push(`${j ? next : first}${piece}`));
  });
  const out: string[] = [];
  let current = [lead(0)];
  let size = key.length;
  for (const line of lines) {
    if (current.length > 1 && size + line.length + 1 > max) {
      out.push(current.join("\n"));
      const opening = lead(out.length);
      current = [opening];
      size = opening.length;
    }
    current.push(line);
    size += line.length + 1;
  }
  out.push(current.join("\n"));
  return out;
}

/**
 * A table in passages of whole rows, each starting with the table's header (ADR 0466). A row too
 * long for one passage goes as labelled lines (splitLongRow); nothing is dropped.
 */
export function splitTable(lines: string[], max = TABLE_CHARS): string[] {
  const [first = "", rule = ""] = lines;
  const ruled = lines.length > 1 && TABLE_RULE.test(rule);
  const header = ruled ? `${first.trim()}\n${rule.trim()}` : "";
  const columns = ruled ? cellsOf(first) : [];
  const rows = (ruled ? lines.slice(2) : lines).map((l) => l.trim()).filter(Boolean);
  const room = Math.max(max - header.length - 1, max / 2);
  const out: string[] = [];
  let current: string[] = [];
  let size = 0;
  const push = () => {
    if (current.length) out.push(header ? `${header}\n${current.join("\n")}` : current.join("\n"));
    current = [];
    size = 0;
  };
  for (const row of rows) {
    if (row.length > room) {
      push();
      out.push(...splitLongRow(columns, row, max));
      continue;
    }
    if (size && size + row.length + 1 > room) push();
    current.push(row);
    size += row.length + 1;
  }
  push();
  if (!out.length && header) out.push(header);
  return out;
}

/** Where a splitter stands between two blocks: what a passage after it still needs to know. */
export interface SplitterState {
  /** The headings above, outermost first. */
  trail: string[];
  /** The section's passages get no vector (FULLTEXT_ONLY). */
  fulltextOnly?: boolean;
  /** A table that goes on: its header and rule line, repeated in each of its passages. */
  tableHeader: string[] | null;
  /** Where the lines stand in the original: a page, a slide, a sheet (ADR 0511). */
  location?: KnowledgeLocation | null;
}

/**
 * Cuts Markdown into passages line by line. Prose goes through splitText, tables row by row with
 * their header in every passage (ADR 0466). What it holds is at most one block; `drain` gives the
 * passages ready so far, and `state` is then a checkpoint from which a new splitter goes on.
 */
export class MarkdownSplitter {
  private readonly trail: string[];
  private tableHeader: string[] | null;
  private fulltextOnly: boolean;
  private location: KnowledgeLocation | null;
  private prose: string[] = [];
  private proseChars = 0;
  private rows: string[] = [];
  private rowChars = 0;
  /** The lines of a table seen so far that may still be its header (row, then rule). */
  private headCandidate: string[] = [];
  private ready: Passage[] = [];

  constructor(state?: SplitterState) {
    this.trail = [...(state?.trail ?? [])];
    this.tableHeader = state?.tableHeader ? [...state.tableHeader] : null;
    this.fulltextOnly = state?.fulltextOnly ?? false;
    this.location = state?.location ?? null;
  }

  get heading(): string {
    return this.trail.filter(Boolean).join(" › ");
  }

  /** One line of Markdown (without its line end). */
  push(line: string): void {
    const at = locationOf(line);
    if (at) return this.moveTo(at);
    const h = HEADING.exec(line);
    if (h) {
      this.flushAll();
      const level = h[1]!.length;
      this.trail.length = level - 1;
      this.trail[level - 1] = h[2]!.replace(/[*_`]/g, "").trim();
      this.fulltextOnly = false;
      return;
    }
    if (line.trim() === FULLTEXT_ONLY) {
      this.flushAll();
      this.fulltextOnly = true;
      return;
    }
    if (IMAGE.test(line)) return;
    if (TABLE_ROW.test(line)) return this.tableLine(line);
    this.flushTable();
    this.prose.push(line);
    this.proseChars += line.length + 1;
    // A very long section goes in blocks, cut at an empty line, or anywhere once it is far too long.
    if (this.proseChars > BLOCK_CHARS && (!line.trim() || this.proseChars > BLOCK_CHARS * 16)) this.flushProse();
  }

  /** The passages ready so far; the splitter keeps only what is still open. */
  drain(): Passage[] {
    const out = this.ready;
    this.ready = [];
    return out;
  }

  /** Whether nothing is open: `state` then tells all a new splitter needs to go on. */
  get settled(): boolean {
    return !this.prose.length && !this.rows.length && !this.headCandidate.length;
  }

  get state(): SplitterState {
    return {
      trail: [...this.trail],
      tableHeader: this.tableHeader ? [...this.tableHeader] : null,
      fulltextOnly: this.fulltextOnly,
      location: this.location,
    };
  }

  /** A new place (a page, a slide, a sheet): no passage spans two; a table goes on with its header. */
  private moveTo(at: KnowledgeLocation): void {
    this.flushProse();
    if (this.rows.length) this.emitRows();
    this.location = at;
  }

  /** The end of the text: everything open becomes passages. */
  end(): Passage[] {
    this.flushAll();
    return this.drain();
  }

  private tableLine(line: string): void {
    this.flushProse();
    if (!this.tableHeader && !this.rows.length) {
      // The first two lines decide whether the table has a header (a row and its rule).
      this.headCandidate.push(line);
      if (this.headCandidate.length < 2) return;
      const [first = "", rule = ""] = this.headCandidate;
      this.headCandidate = [];
      if (TABLE_RULE.test(rule)) {
        this.tableHeader = [first, rule];
        return;
      }
      for (const l of [first, rule]) this.addRow(l);
      return;
    }
    this.addRow(line);
  }

  private addRow(line: string): void {
    this.rows.push(line);
    this.rowChars += line.length + 1;
    if (this.rowChars > BLOCK_CHARS) this.emitRows();
  }

  private emitRows(): void {
    const lines = this.tableHeader ? [...this.tableHeader, ...this.rows] : this.rows;
    if (this.rows.length || this.tableHeader) this.emit(splitTable(lines), /^\|\s*#\s*\|/.test(lines[0] ?? ""));
    this.rows = [];
    this.rowChars = 0;
  }

  /** The table ends: its rows go out, and a following one has its own header. */
  private flushTable(): void {
    if (this.headCandidate.length) {
      for (const l of this.headCandidate.splice(0)) this.rows.push(l);
    }
    if (this.rows.length || this.tableHeader) this.emitRows();
    this.tableHeader = null;
  }

  private flushProse(): void {
    const text = this.prose.join("\n").trim();
    if (text) this.emit(splitText(text));
    this.prose = [];
    this.proseChars = 0;
  }

  private flushAll(): void {
    this.flushProse();
    this.flushTable();
  }

  /**
   * Passages of the current section; `numbered`: a table with row numbers, whose range joins the
   * heading and, in a sheet, the passage's place.
   */
  private emit(texts: string[], numbered = false): void {
    const heading = this.heading;
    for (const text of texts) {
      const rows = numbered ? rowsOf(text) : null;
      const location = this.location?.sheet && rows ? { ...this.location, rows } : this.location;
      this.ready.push({
        heading: numbered ? `${heading}${rowRange(rows)}` : heading,
        text,
        ...(this.fulltextOnly ? { vector: false } : {}),
        ...(location ? { location } : {}),
      });
    }
  }
}

/**
 * The content hash of `contentHash` (whitespace runs as one space, trimmed), fed in pieces: the same
 * text gives the same hash whether it came as one string or line by line.
 */
export class ContentHasher {
  private readonly hash: Hash = createHash("sha256");
  private started = false;
  private space = false;

  update(text: string): void {
    for (const token of text.match(/\s+|[^\s]+/g) ?? []) {
      if (/^\s/.test(token)) {
        if (this.started) this.space = true;
        continue;
      }
      if (this.space) this.hash.update(" ");
      this.hash.update(token);
      this.started = true;
      this.space = false;
    }
  }

  digest(): string {
    return this.hash.digest("hex");
  }
}

/** A line of a file and the byte offset right after it (where reading goes on). */
export interface FileLine {
  line: string;
  next: number;
}

/**
 * The lines of a UTF-8 file from a byte offset on, read in blocks of 1 MB: memory holds one block
 * and the line it is in. CRLF and CR count as line ends too. A byte-order mark at the start goes.
 */
export async function* fileLines(path: string, start = 0): AsyncGenerator<FileLine> {
  let carry: Buffer = Buffer.alloc(0);
  let at = start;
  let first = start === 0;
  for await (const chunk of createReadStream(path, { start, highWaterMark: 1 << 20 })) {
    let data = carry.length ? Buffer.concat([carry, chunk as Buffer]) : (chunk as Buffer);
    if (first) {
      first = false;
      if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
        data = data.subarray(3);
        at += 3;
      }
    }
    let from = 0;
    for (let i = 0; i < data.length; i++) {
      const b = data[i];
      if (b !== 0x0a && b !== 0x0d) continue;
      // A CR right at the end of the block may be the first half of a CRLF: wait for the next block.
      if (b === 0x0d && i === data.length - 1) break;
      const end = b === 0x0d && data[i + 1] === 0x0a ? i + 2 : i + 1;
      at += end - from;
      yield { line: data.subarray(from, i).toString("utf8"), next: at };
      from = end;
      i = end - 1;
    }
    carry = Buffer.from(data.subarray(from));
  }
  if (carry.length) yield { line: carry.toString("utf8"), next: at + carry.length };
}

/** The lines of a string, as `fileLines` gives those of a file (offsets in characters). */
export function* textLines(text: string): Generator<FileLine> {
  let at = 0;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    at += line.length + 1;
    yield { line, next: at };
  }
}
