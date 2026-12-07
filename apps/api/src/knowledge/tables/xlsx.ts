import type { Readable } from "node:stream";
import { XmlStream, type XmlHandler } from "./xml.js";
import { entryText, zipEntries, ZipRefused, type ZipEntry } from "./zip.js";

/**
 * XLSX (and XLSM without macros) read sheet by sheet, row by row (ADR 0473): the workbook names
 * the sheets, the shared strings and the styles are read once (the styles say which numbers are
 * dates, percentages, amounts or quantities with a unit), and each sheet's XML streams through the
 * XML reader. A cell is its text: shared or inline strings, numbers as stored (never rounded to what
 * the sheet shows) with the percent sign, the currency or the unit their format shows (ADR 0542),
 * dates as ISO dates, TRUE/FALSE.
 */

/**
 * A sheet starts, or a row of it: `at` is its number in the sheet (ADR 0511), empty rows counted.
 * `uncomputed`, at a sheet's end: cells of it holding a formula without a stored value (ADR 0529), so
 * their result is unknown here (the reader computes nothing).
 */
export type TableEvent =
  { sheet: string } | { row: string[]; at?: number } | { uncomputed: number } | { merges: Merge[] };

/**
 * Cells joined into one (ADR 0542): rows by their number in the sheet, columns 0-based. A header's
 * merged cell names every column it spans.
 */
export interface Merge {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

/** Reads a whole small part (workbook, relations, styles) through the XML reader. */
async function parse(stream: Readable, handler: XmlHandler): Promise<void> {
  const xml = new XmlStream(handler);
  for await (const piece of stream) xml.write(piece as string);
  xml.end();
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** Column letters of a cell reference ("BC12") as a 0-based index. */
export function columnOf(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

/** A merged range as a sheet writes it ("B1:D2"). */
export function mergeOf(ref: string): Merge | null {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return null;
  return { r1: Number(m[2]), c1: columnOf(m[1] ?? ""), r2: Number(m[4]), c2: columnOf(m[3] ?? "") };
}

/** Excel's built-in number formats that are dates or times. */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
/** Excel's built-in percent formats. */
const PERCENT_FORMATS = new Set([9, 10]);

/** What a number's format shows besides the number: a date, a percent sign, or a unit or currency. */
export type NumberShape = { kind: "date" } | { kind: "percent" } | { kind: "unit"; unit: string };

/**
 * What a format code shows (its first section, for positive numbers): a date or time (d, m, y, h, s
 * outside quotes and brackets), a percent sign, or a unit: a currency in brackets ("[$€-407]",
 * "[$EUR]"), a quoted text (`0 "kg"`), an escaped or bare currency sign. Null: a plain number.
 */
export function shapeOf(code: string): NumberShape | null {
  const first = code.split(/(?<!\\);/)[0] ?? "";
  const bare = first.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  if (/[dmyhs]/i.test(bare.replace(/General/gi, ""))) return { kind: "date" };
  if (bare.includes("%")) return { kind: "percent" };
  const units = [
    ...[...first.matchAll(/\[\$([^\]-]+)(?:-[0-9A-Fa-f]+)?\]/g)].map((m) => m[1] ?? ""),
    ...[...first.matchAll(/"([^"]*)"/g)].map((m) => m[1] ?? ""),
    ...[...first.matchAll(/\\(.)/g)].map((m) => m[1] ?? ""),
    ...(bare.match(/[€$£¥]/g) ?? []),
  ]
    .join("")
    .trim();
  return /[\p{L}€$£¥]/u.test(units) ? { kind: "unit", unit: units.replace(/\s+/g, " ") } : null;
}

/** An Excel date serial as an ISO date (and time, when it has one). */
export function excelDate(serial: number, date1904: boolean): string {
  const ms = Math.round((serial + (date1904 ? 1462 : 0) - 25569) * 86_400_000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  return Number.isInteger(serial) ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ");
}

interface Workbook {
  sheets: { name: string; part: string }[];
  date1904: boolean;
  shared: string | null;
  styles: string | null;
}

async function workbook(path: string, parts: Map<string, ZipEntry>, max: number): Promise<Workbook> {
  const book = parts.get("xl/workbook.xml");
  if (!book) throw new ZipRefused("no workbook");
  const sheets: { name: string; id: string }[] = [];
  let date1904 = false;
  await parse(entryText(path, book, max), {
    open(name, attrs) {
      if (local(name) === "sheet")
        sheets.push({ name: attrs.name ?? `Sheet ${sheets.length + 1}`, id: attrs["r:id"] ?? attrs.id ?? "" });
      if (local(name) === "workbookPr") date1904 = attrs.date1904 === "1" || attrs.date1904 === "true";
    },
    close() {},
    text() {},
  });
  const targets = new Map<string, string>();
  let shared: string | null = null;
  let styles: string | null = null;
  const rels = parts.get("xl/_rels/workbook.xml.rels");
  if (rels)
    await parse(entryText(path, rels, max), {
      open(name, attrs) {
        if (local(name) !== "Relationship" || !attrs.Target) return;
        const target = attrs.Target.startsWith("/") ? attrs.Target.slice(1) : `xl/${attrs.Target.replace(/^\.\//, "")}`;
        targets.set(attrs.Id ?? "", target);
        if (attrs.Type?.endsWith("/sharedStrings")) shared = target;
        if (attrs.Type?.endsWith("/styles")) styles = target;
      },
      close() {},
      text() {},
    });
  return {
    sheets: sheets.map((s, i) => ({ name: s.name, part: targets.get(s.id) ?? `xl/worksheets/sheet${i + 1}.xml` })),
    date1904,
    shared: shared ?? (parts.has("xl/sharedStrings.xml") ? "xl/sharedStrings.xml" : null),
    styles: styles ?? (parts.has("xl/styles.xml") ? "xl/styles.xml" : null),
  };
}

/** The shared strings: each `<si>`'s text runs, phonetic guides left out. */
async function sharedStrings(path: string, entry: ZipEntry | undefined, max: number): Promise<string[]> {
  const out: string[] = [];
  if (!entry) return out;
  let current: string | null = null;
  let inText = false;
  let phonetic = 0;
  await parse(entryText(path, entry, max), {
    open(name) {
      const n = local(name);
      if (n === "si") current = "";
      else if (n === "rPh") phonetic++;
      else if (n === "t") inText = phonetic === 0;
    },
    close(name) {
      const n = local(name);
      if (n === "si") {
        out.push(current ?? "");
        current = null;
      } else if (n === "rPh") phonetic--;
      else if (n === "t") inText = false;
    },
    text(t) {
      if (inText && current !== null) current += t;
    },
  });
  return out;
}

/** What each cell style (by its index) shows besides a number: dates, percentages, units. */
async function styleShapes(path: string, entry: ZipEntry | undefined, max: number): Promise<Map<number, NumberShape>> {
  const out = new Map<number, NumberShape>();
  if (!entry) return out;
  const custom = new Map<number, string>();
  let inXfs = false;
  let index = 0;
  await parse(entryText(path, entry, max), {
    open(name, attrs) {
      const n = local(name);
      if (n === "numFmt") custom.set(Number(attrs.numFmtId), attrs.formatCode ?? "");
      else if (n === "cellXfs") inXfs = true;
      else if (n === "xf" && inXfs) {
        const id = Number(attrs.numFmtId ?? 0);
        const shape: NumberShape | null = DATE_FORMATS.has(id)
          ? { kind: "date" }
          : PERCENT_FORMATS.has(id)
            ? { kind: "percent" }
            : custom.has(id)
              ? shapeOf(custom.get(id) ?? "")
              : null;
        if (shape) out.set(index, shape);
        index++;
      }
    },
    close(name) {
      if (local(name) === "cellXfs") inXfs = false;
    },
    text() {},
  });
  return out;
}

/** The sheets and rows of an XLSX file, in order. `max`: what one part may unpack to. */
export async function* xlsxRows(path: string, max: number): AsyncGenerator<TableEvent> {
  const parts = new Map(zipEntries(path).map((e) => [e.name, e]));
  const book = await workbook(path, parts, max);
  const shared = await sharedStrings(path, book.shared ? parts.get(book.shared) : undefined, max);
  const shapes = await styleShapes(path, book.styles ? parts.get(book.styles) : undefined, max);
  for (const sheet of book.sheets) {
    const entry = parts.get(sheet.part);
    if (!entry) continue;
    yield { sheet: sheet.name };
    const ready: { row: string[]; at: number }[] = [];
    let row: string[] | null = null;
    let at = 0;
    let cell: { col: number; type: string; style: number; formula: boolean } | null = null;
    let value = "";
    let inValue = false;
    let uncomputed = 0;
    const merges: Merge[] = [];
    const xml = new XmlStream({
      open(name, attrs) {
        const n = local(name);
        if (n === "row") {
          row = [];
          // Its number as the sheet writes it; without one, the next after the last.
          const r = Number(attrs.r);
          at = Number.isInteger(r) && r > 0 ? r : at + 1;
        } else if (n === "c" && row) {
          cell = {
            col: attrs.r ? columnOf(attrs.r) : row.length,
            type: attrs.t ?? "n",
            style: Number(attrs.s ?? 0),
            formula: false,
          };
          value = "";
        } else if (n === "f" && cell) cell.formula = true;
        else if (n === "mergeCell" && attrs.ref) {
          const m = mergeOf(attrs.ref);
          if (m) merges.push(m);
        } else if ((n === "v" || n === "t") && cell) inValue = true;
      },
      close(name) {
        const n = local(name);
        if (n === "v" || n === "t") inValue = false;
        else if (n === "c" && row && cell) {
          const c: { col: number; type: string; style: number; formula: boolean } = cell;
          // A formula whose program saved no result (generated files often don't): its value is unknown.
          if (c.formula && value === "") uncomputed++;
          while (row.length < c.col) row.push("");
          row[c.col] = cellText(c, value, shared, shapes, book.date1904);
          cell = null;
        } else if (n === "row" && row) {
          if (row.some((v) => v !== "")) ready.push({ row, at });
          row = null;
        }
      },
      text(t) {
        if (inValue) value += t;
      },
    });
    for await (const piece of entryText(path, entry, max)) {
      xml.write(piece as string);
      yield* ready.splice(0);
    }
    xml.end();
    yield* ready.splice(0);
    // Merged cells stand after the rows in the sheet's XML: the reader learns them at the sheet's end.
    if (merges.length) yield { merges };
    if (uncomputed) yield { uncomputed };
  }
}

/**
 * A decimal written as text, times 100 ("0.155" → "15.5"), without going through a float; a value
 * in another form (with an exponent) through Number, to 15 digits.
 */
export function percentOf(value: string): string {
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(value);
  if (!m) return String(Number((Number(value) * 100).toPrecision(15)));
  const whole = m[2] ?? "";
  const digits = `${whole}${(m[3] ?? "").padEnd(2, "0")}`;
  const int = digits.slice(0, whole.length + 2).replace(/^0+(?=\d)/, "");
  const frac = digits.slice(whole.length + 2).replace(/0+$/, "");
  return `${m[1]}${int || "0"}${frac ? `.${frac}` : ""}`;
}

/** A number with what its format shows besides it. */
function shaped(value: string, shape: NumberShape | undefined, date1904: boolean): string {
  const n = Number(value);
  if (value === "" || !shape || !Number.isFinite(n)) return value;
  if (shape.kind === "date") return excelDate(n, date1904);
  if (shape.kind === "percent") return `${percentOf(value)}%`;
  return `${value} ${shape.unit}`;
}

function cellText(
  cell: { type: string; style: number },
  value: string,
  shared: string[],
  shapes: Map<number, NumberShape>,
  date1904: boolean,
): string {
  switch (cell.type) {
    case "s":
      return shared[Number(value)] ?? "";
    case "b":
      return value === "1" ? "TRUE" : "FALSE";
    case "str":
    case "inlineStr":
    case "e":
      return value;
    default:
      return shaped(value, shapes.get(cell.style), date1904);
  }
}
