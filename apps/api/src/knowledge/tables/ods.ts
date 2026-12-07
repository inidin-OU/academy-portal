import { XmlStream } from "./xml.js";
import { percentOf, type Merge, type TableEvent } from "./xlsx.js";
import { entryText, zipEntries, ZipRefused } from "./zip.js";

/**
 * OpenDocument spreadsheets (ODS) read table by table, row by row (ADR 0473), from `content.xml`.
 * Repeated rows and cells (`number-rows-repeated`, `number-columns-repeated`) are spelled out only
 * where they hold something and only up to a bound, so a sheet of a million empty rows or a row of
 * 16,384 empty cells costs nothing. Amounts keep their currency and percentages their sign, and cells
 * spanning several columns or rows are passed on as merges (ADR 0542).
 */

/** How often one repeated row or cell with content is written out at most. */
const MAX_REPEAT = 1000;

const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** A cell's value: the typed value where there is one, with its currency or percent sign, else its text. */
function cellValue(attrs: Record<string, string>, text: string): string {
  switch (attrs["office:value-type"]) {
    case "float":
      return attrs["office:value"] ?? text;
    case "percentage":
      return attrs["office:value"] !== undefined ? `${percentOf(attrs["office:value"])}%` : text;
    case "currency":
      return attrs["office:value"] !== undefined && attrs["office:currency"]
        ? `${attrs["office:value"]} ${attrs["office:currency"]}`
        : text;
    case "date":
      return (attrs["office:date-value"] ?? text).replace("T", " ").replace(/ 00:00:00$/, "");
    case "time":
      return attrs["office:time-value"] ?? text;
    case "boolean":
      return attrs["office:boolean-value"] === "true" ? "TRUE" : "FALSE";
    default:
      return text;
  }
}

/** A cell spanning several columns or rows (`row`: its number, `col`: its column, 0-based), or null. */
function spanned(attrs: Record<string, string>, row: number, col: number): Merge | null {
  const cols = Math.max(1, Number(attrs["table:number-columns-spanned"] ?? 1));
  const rows = Math.max(1, Number(attrs["table:number-rows-spanned"] ?? 1));
  return cols > 1 || rows > 1 ? { r1: row, c1: col, r2: row + rows - 1, c2: col + cols - 1 } : null;
}

/** The tables and rows of an ODS file, in order. `max`: what `content.xml` may unpack to. */
export async function* odsRows(path: string, max: number): AsyncGenerator<TableEvent> {
  const content = zipEntries(path).find((e) => e.name === "content.xml");
  if (!content) throw new ZipRefused("no content.xml");
  const ready: TableEvent[] = [];
  let row: string[] | null = null;
  let rowRepeat = 1;
  /** The rows of the table so far, repeated ones counted: the next row's number is one more (ADR 0511). */
  let rowAt = 0;
  /** Empty cells seen since the last one with content: written only when content follows. */
  let gap = 0;
  /** Cells of the table with a formula but no value (ADR 0529), repeated ones counted. */
  let uncomputed = 0;
  /** Cells spanning several columns or rows in the table so far. */
  let merges: Merge[] = [];
  let cell: { attrs: Record<string, string>; repeat: number } | null = null;
  let text = "";
  let paragraphs = 0;
  const xml = new XmlStream({
    open(name, attrs) {
      const n = local(name);
      if (n === "table" && name.startsWith("table:")) {
        ready.push({ sheet: attrs["table:name"] ?? "Table" });
        rowAt = 0;
        uncomputed = 0;
        merges = [];
      } else if (n === "table-row") {
        row = [];
        gap = 0;
        rowRepeat = Math.max(1, Number(attrs["table:number-rows-repeated"] ?? 1));
      } else if ((n === "table-cell" || n === "covered-table-cell") && row) {
        cell = { attrs, repeat: Math.max(1, Number(attrs["table:number-columns-repeated"] ?? 1)) };
        text = "";
        paragraphs = 0;
      } else if (cell && n === "p") {
        if (paragraphs++) text += " ";
      } else if (cell && n === "s") text += " ".repeat(Math.min(100, Number(attrs["text:c"] ?? 1)));
      else if (cell && (n === "tab" || n === "line-break")) text += " ";
    },
    close(name) {
      const n = local(name);
      if ((n === "table-cell" || n === "covered-table-cell") && row && cell) {
        const value = cellValue(cell.attrs, text).trim();
        // A formula whose program saved no result: its value is unknown here (the reader computes nothing).
        if (cell.attrs["table:formula"] && !value) uncomputed += cell.repeat * rowRepeat;
        if (!value) gap += cell.repeat;
        else {
          for (; gap > 0; gap--) row.push("");
          const merge = spanned(cell.attrs, rowAt + 1, row.length);
          if (merge) merges.push(merge);
          for (let i = 0; i < Math.min(cell.repeat, MAX_REPEAT); i++) row.push(value);
        }
        cell = null;
      } else if (n === "table-row" && row) {
        if (row.length)
          for (let i = 0; i < Math.min(rowRepeat, MAX_REPEAT); i++) ready.push({ row: [...row], at: rowAt + i + 1 });
        rowAt += rowRepeat;
        row = null;
      } else if (n === "table" && name.startsWith("table:")) {
        if (merges.length) ready.push({ merges });
        if (uncomputed) ready.push({ uncomputed });
        merges = [];
        uncomputed = 0;
      }
    },
    text(t) {
      if (cell) text += t;
    },
  });
  for await (const piece of entryText(path, content, max)) {
    xml.write(piece as string);
    yield* ready.splice(0);
  }
  xml.end();
  yield* ready.splice(0);
}
