import type { Merge } from "./xlsx.js";

/**
 * A table's header over several rows (ADR 0542): a group heading over its columns ("Kosten" over
 * "netto" and "brutto"), joined into one name per column ("Kosten › netto"), so every row of every
 * passage still says what its numbers are. Merged cells (XLSX `mergeCell`, ODS spans) say which
 * columns a heading spans; without them (CSV, or a sheet that leaves the cells apart) a first row with
 * gaps that the next row fills reads the same way. A second row of plain values is never taken for a
 * header: the rows below a header carry numbers, dates or a row that fills no gap.
 */

/** Rows a header may span at most. */
export const HEADER_ROWS = 3;

/** A value of a table row rather than a heading: a number, an amount, a percentage or a date. */
const VALUE =
  /^[-+−]?[\d.,'\s ]*\d[\d.,'\s ]*(?:\s?(?:%|[€$£¥]|[A-Z]{3}))?$|^\d{4}-\d{2}-\d{2}|^\d{1,2}\.\d{1,2}\.\d{2,4}/;

const isHeading = (cells: string[]) => cells.some((c) => c.trim()) && cells.every((c) => !VALUE.test(c.trim()));

/** Cells of a row past `cells` count as empty. */
const at = (cells: string[], i: number) => (cells[i] ?? "").trim();
const lastFilled = (cells: string[]) => cells.reduce((last, c, i) => (c.trim() ? i : last), -1);

/** Rows with each merged range's value written into every cell it spans; `first`: the first row's number. */
function spread(rows: string[][], merges: Merge[], first: number): string[][] {
  const out = rows.map((r) => [...r]);
  for (const m of merges) {
    const value = at(rows[m.r1 - first] ?? [], m.c1);
    if (!value) continue;
    for (let r = Math.max(m.r1, first); r <= Math.min(m.r2, first + rows.length - 1); r++)
      for (let c = m.c1; c <= m.c2; c++) {
        const row = out[r - first];
        if (!row) continue;
        while (row.length <= c) row.push("");
        if (!at(row, c)) row[c] = value;
      }
  }
  return out;
}

/** Whether row `k` continues the header of rows 0…k-1. */
function continues(rows: string[][], k: number, merges: Merge[], first: number): boolean {
  const row = rows[k] ?? [];
  const prev = rows[k - 1] ?? [];
  if (!isHeading(row)) return false;
  // A merged heading in the rows above that spans columns, or one that reaches down into this row.
  const above = merges.some((m) => m.r1 - first < k && m.r1 >= first && (m.c2 > m.c1 || m.r2 - first >= k));
  if (above) return true;
  // Without merges: the row above has gaps after a heading, this row fills them all, and it stays empty
  // under every heading of the row above that spans no gap (a column of its own, such as "Artikel").
  const end = Math.max(lastFilled(prev), lastFilled(row));
  let fills = false;
  for (let i = 1; i <= end; i++) {
    if (at(prev, i)) continue;
    if (!at(row, i)) return false;
    fills ||= lastFilled(prev.slice(0, i)) >= 0;
  }
  if (!fills) return false;
  for (let i = 0; i <= end; i++) if (at(prev, i) && (i === end || at(prev, i + 1)) && at(row, i)) return false;
  return true;
}

/**
 * The header of a table from its first rows: one name per column and how many rows it took. A heading
 * without a merge spans the gaps to its right that a lower header row fills.
 */
export function headerOf(rows: string[][], merges: Merge[] = [], first = 1): { header: string[]; rows: number } {
  if (!rows.length) return { header: [], rows: 0 };
  let n = 1;
  while (n < Math.min(HEADER_ROWS, rows.length) && continues(rows, n, merges, first)) n++;
  const grid = spread(rows.slice(0, n), merges, first);
  // Without a merge, a heading spans the gaps to its right that the row below fills.
  for (let r = 0; r < n - 1; r++) {
    const upper = grid[r] ?? [];
    const lower = grid[r + 1] ?? [];
    for (let c = 1; c < lower.length; c++)
      if (!at(upper, c) && at(lower, c) && at(upper, c - 1)) upper[c] = upper[c - 1] ?? "";
  }
  const width = Math.max(...grid.map((r) => r.length));
  const header = Array.from({ length: width }, (_, c) => {
    const parts: string[] = [];
    for (const row of grid) {
      const v = at(row, c).replace(/\s+/g, " ");
      if (v && parts.at(-1) !== v) parts.push(v);
    }
    return parts.join(" › ");
  });
  return { header, rows: n };
}
