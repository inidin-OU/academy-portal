import { createReadStream } from "node:fs";
import { StringDecoder } from "node:string_decoder";

/**
 * CSV and TSV read as a stream of rows (ADR 0473), RFC 4180: fields in double quotes may hold the
 * delimiter, line breaks and doubled quotes. The delimiter is the one of `, ; \t |` the first line
 * has most of outside quotes (TSV: always the tab). UTF-8 with or without its byte-order mark, and
 * UTF-16 by its mark. Memory holds one block of the file and the row it is in.
 */

/** A field longer than this is no table any more: the file is refused rather than held. */
const MAX_FIELD = 8 * 1048576;
const CR = "\r";
const LF = "\n";
const QUOTE = '"';

export class CsvRefused extends Error {}

/** The delimiter a first line most likely uses. */
export function delimiterOf(line: string): string {
  let best = ",";
  let most = 0;
  for (const d of [",", ";", "\t", "|"]) {
    let n = 0;
    let quoted = false;
    for (const c of line) {
      if (c === QUOTE) quoted = !quoted;
      else if (c === d && !quoted) n++;
    }
    if (n > most) {
      most = n;
      best = d;
    }
  }
  return best;
}

/** The state of one CSV between two blocks of text. */
class CsvParser {
  field = "";
  row: string[] = [];
  quoted = false;
  afterQuote = false;

  constructor(private readonly delimiter: string) {}

  /**
   * The rows complete in `text`; what isn't complete waits. Sets `held` to the part of `text` to
   * hold back (a quote or a CR at its very end, whose meaning the next block decides), unless it is
   * the last block.
   */
  *parse(text: string, last: boolean, rows: { held: string }): Generator<string[]> {
    rows.held = "";
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!;
      if (!last && i === text.length - 1 && (c === CR || (c === QUOTE && this.quoted))) {
        rows.held = c;
        return;
      }
      if (this.quoted) i = this.inQuotes(text, i);
      else if (c === QUOTE && !this.field && !this.afterQuote) this.quoted = true;
      else if (c === this.delimiter) this.next();
      else if (c === LF || c === CR) {
        if (c === CR && text[i + 1] === LF) i++;
        this.next();
        yield this.row;
        this.row = [];
      } else this.field += c;
      if (this.field.length > MAX_FIELD) throw new CsvRefused("a field is longer than a table's field can be");
    }
    if (last && (this.field || this.row.length)) {
      this.next();
      yield this.row;
      this.row = [];
    }
  }

  /** One character inside quotes: a doubled quote is one, a single one closes. Returns where it stands. */
  private inQuotes(text: string, i: number): number {
    if (text[i] !== QUOTE) {
      this.field += text[i];
      return i;
    }
    if (text[i + 1] === QUOTE) {
      this.field += QUOTE;
      return i + 1;
    }
    this.quoted = false;
    this.afterQuote = true;
    return i;
  }

  private next(): void {
    this.row.push(this.field);
    this.field = "";
    this.afterQuote = false;
  }
}

/** The rows of a CSV or TSV file, each as its fields. */
export async function* csvRows(path: string, tsv = false): AsyncGenerator<string[]> {
  let decoder: StringDecoder | null = null;
  let parser: CsvParser | null = tsv ? new CsvParser("\t") : null;
  let pending = "";
  const state = { held: "" };
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) {
    let bytes = chunk as Buffer;
    if (!decoder) {
      const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf16le" : null;
      decoder = new StringDecoder(utf16 ?? "utf8");
      if (utf16) bytes = bytes.subarray(2);
      else if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
    }
    const text = pending + decoder.write(bytes);
    pending = "";
    if (!parser) {
      // The delimiter comes from the first line: wait until it is complete.
      const nl = text.search(/[\r\n]/);
      if (nl < 0) {
        pending = text;
        continue;
      }
      parser = new CsvParser(delimiterOf(text.slice(0, nl)));
    }
    yield* parser.parse(text, false, state);
    pending = state.held;
  }
  const rest = pending + (decoder?.end() ?? "");
  parser ??= new CsvParser(tsv ? "\t" : delimiterOf(rest));
  yield* parser.parse(rest, true, state);
}
