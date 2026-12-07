import { createWriteStream, type WriteStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { once } from "node:events";
import { join } from "node:path";
import { csvRows, CsvRefused } from "./csv.js";
import { odsRows } from "./ods.js";
import { headerOf, HEADER_ROWS } from "./header.js";
import { SheetProfile } from "./profile.js";
import { xlsxRows, type Merge, type TableEvent } from "./xlsx.js";
import { XmlRefused } from "./xml.js";
import { ZipRefused } from "./zip.js";

/**
 * The table reader's own process (ADR 0473), started by `read-table.ts` under Node's permission
 * model: it may read the one file and write only into its output folder, and its memory is
 * capped. Arguments: the file, its type, the output folder, the most rows per sheet, the most a
 * part of a zip may unpack to. It writes each sheet's rows as a Markdown table (`sheet-<n>.md`,
 * a row number first) and `sheets.json` with each sheet's name, rows, rows not kept and profile.
 * A header over several rows becomes one name per column (ADR 0542): the first rows wait until the
 * sheet's end, where XLSX names its merged cells, and the rows of them that aren't header go out in
 * `head`, before the sheet's file. A file it refuses ends it with code 2 and the reason on stderr.
 */

export interface SheetResult {
  name: string;
  file: string;
  header: string[];
  rows: number;
  cut: number;
  profile: string;
  /** Cells with a formula but no stored value (ADR 0529). */
  uncomputed: number;
  /** The first rows below the header, written before the sheet's file (ADR 0542). */
  head: string;
}

const cell = (v: string) =>
  v
    .replace(/\r?\n|\r/g, " ")
    .replace(/\|/g, "\\|")
    .trim();

async function* csvEvents(path: string, tsv: boolean): AsyncGenerator<TableEvent> {
  yield { sheet: "Table" };
  // Each record's number, empty ones counted: as a spreadsheet opening the file numbers its rows (ADR 0511).
  let at = 0;
  for await (const row of csvRows(path, tsv)) {
    at++;
    if (row.some((v) => v.trim())) yield { row, at };
  }
}

/** A row as the sheet's file writes it: its number first, then a cell per column. */
const rowLine = (header: string[], cells: string[], at: number) =>
  `| ${at} | ${header.map((_, i) => cell(cells[i] ?? "")).join(" | ")} |\n`;

class SheetWriter {
  header: string[] | null = null;
  rows = 0;
  cut = 0;
  uncomputed = 0;
  merges: Merge[] = [];
  profile: SheetProfile | null = null;
  /** The first rows, kept until the sheet's end decides how many are header. */
  private readonly first: { cells: string[]; at: number }[] = [];
  private readonly out: WriteStream;

  constructor(
    readonly name: string,
    readonly file: string,
    private readonly maxRows: number,
    private readonly region?: string,
  ) {
    this.out = createWriteStream(file, { mode: 0o600 });
  }

  /** An event of the sheet: a row, its formulas without a value, its merged cells. */
  async take(e: Exclude<TableEvent, { sheet: string }>): Promise<void> {
    if ("uncomputed" in e) this.uncomputed += e.uncomputed;
    else if ("merges" in e) this.merges.push(...e.merges);
    else await this.add(e.row, e.at);
  }

  /** A row; `at`: its number in the sheet (else counted from the first row as row 1). */
  async add(cells: string[], at?: number): Promise<void> {
    const number = at ?? this.first.length + this.rows + this.cut + 1;
    if (this.first.length < HEADER_ROWS + 1) {
      this.first.push({ cells, at: number });
      if (!this.header) {
        this.header = cells.map((h, i) => cell(h) || `Column ${i + 1}`);
        this.profile = new SheetProfile(this.name, this.header, this.region);
      }
      return;
    }
    // The first rows below the header still wait: as many as may turn out to be values are kept free.
    if (this.rows + this.first.length - 1 >= this.maxRows) {
      this.cut++;
      return;
    }
    this.rows++;
    // Cells past the header get columns of their own.
    const header = this.widen(cells.length);
    this.profile?.add(cells);
    if (!this.out.write(rowLine(header, cells, number))) await once(this.out, "drain");
  }

  /** The header, with a column of its own for each cell past it. */
  private widen(width: number): string[] {
    const header = (this.header ??= []);
    while (header.length < width) header.push(`Column ${header.length + 1}`);
    return header;
  }

  /** The sheet's end: its header from the first rows and their merges; the rows below it, in order. */
  private settle(): string {
    if (!this.first.length) return "";
    const top = this.first.map((r) => r.cells);
    const { header, rows } = headerOf(top, this.merges, this.first[0]?.at ?? 1);
    const width = Math.max(this.header?.length ?? 0, header.length);
    this.header = Array.from({ length: width }, (_, i) => cell(header[i] ?? "") || `Column ${i + 1}`);
    this.profile?.rename(this.header);
    const kept = this.first.slice(rows).filter(() => (this.rows < this.maxRows ? ++this.rows : !++this.cut));
    const wide = this.widen(Math.max(0, ...kept.map((r) => r.cells.length)));
    // They lead the profile's examples, in their order: added to the front from the last.
    for (const r of [...kept].reverse()) this.profile?.add(r.cells, true);
    return kept.map((r) => rowLine(wide, r.cells, r.at)).join("");
  }

  async close(): Promise<SheetResult | null> {
    this.out.end();
    await once(this.out, "close");
    if (!this.header || !this.profile) return null;
    const head = this.settle();
    return {
      head,
      name: this.name,
      file: this.file,
      header: this.header,
      rows: this.rows,
      cut: this.cut,
      profile: this.profile.text(),
      uncomputed: this.uncomputed,
    };
  }
}

async function main(): Promise<void> {
  const [path = "", ext = "", out = "", maxRows = "0", maxPart = "0", region = ""] = process.argv.slice(2);
  const events =
    ext === "csv" || ext === "tsv"
      ? csvEvents(path, ext === "tsv")
      : ext === "ods"
        ? odsRows(path, Number(maxPart))
        : xlsxRows(path, Number(maxPart));
  const sheets: SheetResult[] = [];
  let current: SheetWriter | null = null;
  for await (const e of events) {
    if ("sheet" in e) {
      const done = await current?.close();
      if (done) sheets.push(done);
      current = new SheetWriter(
        e.sheet,
        join(out, `sheet-${sheets.length + 1}.md`),
        Number(maxRows),
        region || undefined,
      );
    } else await current?.take(e);
  }
  const last = await current?.close();
  if (last) sheets.push(last);
  await writeFile(join(out, "sheets.json"), JSON.stringify(sheets));
}

main().then(
  () => process.exit(0),
  (err: unknown) => {
    const refused = err instanceof CsvRefused || err instanceof XmlRefused || err instanceof ZipRefused;
    process.stderr.write(`${JSON.stringify({ refused, reason: err instanceof Error ? err.message : String(err) })}\n`);
    process.exit(refused ? 2 : 1);
  },
);
