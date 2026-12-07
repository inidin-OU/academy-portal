import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import type { KnowledgeReadGap } from "@academy/contracts";
import type { FileLimits } from "../file-check.js";
import { currentRegion } from "../../ai/region-scope.js";
import { FULLTEXT_ONLY } from "../markdown-stream.js";
import { addGap, locationLine } from "../read-gaps.js";
import type { SheetResult } from "./reader-cli.js";

/**
 * Tables read by the platform's own reader (ADR 0473): CSV, TSV, XLSX, XLSM (without macros) and
 * ODS, row by row, in a process of their own under Node's permission model (it reads the one file
 * and writes only into its folder; no child processes, workers or addons) with a memory cap and a
 * deadline. The result is Markdown on disk: per sheet its name, its profile, then its rows as a
 * table with a row number first. A sheet of more rows than the platform embeds keeps its rows for
 * the full-text search only (`FULLTEXT_ONLY`, ADR 0473); rows past the most per sheet aren't
 * kept, and say so.
 */

export const TABLE_TYPES = ["csv", "tsv", "xlsx", "xlsm", "ods"];
/** The reader's memory at most (shared strings of a big workbook), at least, and its deadline. */
const HEAP_MB = 1536;
const MIN_HEAP_MB = 256;
const DEADLINE_MS = 3 * 60 * 60_000;

/**
 * The reader's heap: it runs in the API's service, under that unit's MemoryMax (deploy/sizing.sh),
 * beside the API's own heap. Half of what the process may still take there, so a big workbook
 * stops the reader with "too large" instead of the system's OOM killer stopping the API.
 */
export function readerHeapMb(available = process.availableMemory()): number {
  return Math.max(MIN_HEAP_MB, Math.min(HEAP_MB, Math.floor(available / 1048576 / 2)));
}

export type TableOutcome =
  | { markdownFile: string; cut: { reason: "limit_rows"; count: number } | null; gaps: KnowledgeReadGap[] }
  | { skipped: string };

/** What a reader that didn't finish says to the operator: why, in its own words (the end of stderr). */
export interface ReaderFailure {
  reason: string;
  code: number | null;
  signal: string | null;
  stderr: string;
}

let bundled: Promise<string> | null = null;

/**
 * From the source (tests, development) the reader is bundled once into one file, as the build has
 * it (tsup.config.ts, dist-table-reader): its process then needs to read nothing but that file and
 * the table.
 */
async function bundle(source: string): Promise<string> {
  const require = createRequire(createRequire(import.meta.url).resolve("tsup/package.json"));
  const esbuild = require("esbuild") as { build(options: Record<string, unknown>): Promise<unknown> };
  const dir = join(tmpdir(), `academy-table-reader-${process.pid}`);
  await mkdir(dir, { recursive: true });
  const outfile = join(dir, "reader-cli.mjs");
  await esbuild.build({
    entryPoints: [source],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node26",
    outfile,
    logLevel: "silent",
  });
  return outfile;
}

/** The build's reader, beside the API's dist (tsup.config.ts). */
export const BUILT_READER = join("dist-table-reader", "reader-cli.mjs");

/** The reader's script: the build's one file, or bundled from the source next to this file. */
async function script(): Promise<string> {
  const here = fileURLToPath(import.meta.url);
  if (here.endsWith(".ts")) return (bundled ??= bundle(join(dirname(here), "reader-cli.ts")));
  for (let dir = dirname(here); dir !== dirname(dir); dir = dirname(dir)) {
    const file = join(dir, BUILT_READER);
    if (existsSync(file)) return file;
  }
  throw new Error("the table reader's script is missing from the build (dist-table-reader)");
}

/**
 * Reads a table into Markdown. `failed` hears of a reader that stopped for its own reasons (not the
 * file's); `reader` names the reader's script (tests run the build's).
 */
export async function readTable(
  path: string,
  ext: string,
  limits: FileLimits,
  dir: string,
  opts: { failed?: (f: ReaderFailure) => void; reader?: () => Promise<string> } = {},
): Promise<TableOutcome> {
  const { failed = () => {}, reader = script } = opts;
  const out = await mkdtemp(join(dir, "table-"));
  try {
    const file = await reader();
    const child = spawn(
      process.execPath,
      [
        "--permission",
        // The table and the reader's one file: nothing else, not the build's other code or packages.
        `--allow-fs-read=${path}`,
        `--allow-fs-read=${file}`,
        `--allow-fs-write=${out}`,
        `--max-old-space-size=${readerHeapMb()}`,
        file,
        path,
        ext,
        out,
        String(limits.maxRowsPerSheet),
        String(limits.maxUnpackedTableMb * 1048576),
        // The organisation's region for reading numbers (ADR 0514): the reader runs apart from its scope.
        currentRegion() ?? "",
      ],
      // No settings of the API (database, keys) reach it: only what Node needs to start.
      {
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          PATH: process.env.PATH ?? "",
          ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        },
      },
    );
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr = (stderr + d).slice(-4000)));
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      child.kill("SIGKILL");
    }, DEADLINE_MS);
    const [code, signal] = (await once(child, "exit")) as [number | null, NodeJS.Signals | null];
    clearTimeout(timer);
    if (code !== 0) {
      const reason = refusal(code, signal, stderr, late);
      // A refused file is the file's matter; anything else the operator needs to see, in its words.
      if (reason !== "table_unreadable" && reason !== "unpacked_too_large")
        failed({ reason, code, signal, stderr: stderr.trim().slice(-1500) });
      return { skipped: reason };
    }
    const sheets = JSON.parse(await readFile(join(out, "sheets.json"), "utf8")) as SheetResult[];
    if (!sheets.length) return { skipped: "empty" };
    const markdownFile = `${path}.md`;
    await assemble(markdownFile, sheets, limits.vectorRowsPerSheet);
    const cut = sheets.reduce((n, s) => n + s.cut, 0);
    // Formulas without a stored value: their cells are empty here, the table is read in part (ADR 0529).
    const gaps = addGap(
      [],
      "formulas_without_value",
      sheets.reduce((n, s) => n + (s.uncomputed ?? 0), 0),
    );
    return { markdownFile, cut: cut ? { reason: "limit_rows", count: cut } : null, gaps };
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

/** The last words of a V8 that ran out of its heap (--max-old-space-size). */
const OUT_OF_MEMORY = /JavaScript heap out of memory|Reached heap limit|Allocation failed/;

/**
 * Why the reader stopped: a file it refused; one too big for its memory or its deadline; or the
 * reader itself failing (a crash, a permission it lacked), which says nothing about the table.
 */
export function refusal(code: number | null, signal: string | null, stderr: string, late = false): string {
  const last = stderr.trim().split("\n").at(-1) ?? "";
  let said: { refused?: boolean; reason?: string } = {};
  try {
    said = JSON.parse(last) as typeof said;
  } catch {
    // Not the reader's own word: Node or the system stopped it.
  }
  if (code === 2 && said.refused) return /unpack/.test(said.reason ?? "") ? "unpacked_too_large" : "table_unreadable";
  if (late || OUT_OF_MEMORY.test(stderr)) return "table_too_large";
  // V8 aborts when its heap is full: the signal says so even if its last words change (ADR 0527).
  if (signal === "SIGABRT" || code === 134) return "table_too_large";
  // Killed from outside without a word: the system's out-of-memory killer (the service's MemoryMax).
  if (signal === "SIGKILL" && !stderr.trim()) return "table_too_large";
  return "table_reader_failed";
}

/** The sheets as one Markdown file: name, profile, rows; each sheet's rows copied from its file. */
async function assemble(file: string, sheets: SheetResult[], vectorRows: number): Promise<void> {
  const out = createWriteStream(file, { mode: 0o600 });
  const write = async (text: string) => {
    if (!out.write(text)) await once(out, "drain");
  };
  for (const s of sheets) {
    const header = ["#", ...s.header].map((h) => h.replace(/\|/g, "\\|"));
    // The sheet is the place of its passages; their rows join it as they are cut (ADR 0511).
    await write(`# ${s.name.replace(/[\r\n]+/g, " ")}\n\n${locationLine({ sheet: s.name })}\n\n`);
    await write(`## Table profile\n\n${s.profile}\n\n## Rows\n\n`);
    if (s.rows > vectorRows) await write(`${FULLTEXT_ONLY}\n`);
    await write(`| ${header.join(" | ")} |\n|${header.map(() => "---").join("|")}|\n`);
    // The first rows below the header, held until the header was known (ADR 0542), then the rest.
    if (s.head) await write(s.head);
    await pipeline(createReadStream(s.file), out, { end: false });
    await write("\n");
  }
  out.end();
  await once(out, "close");
}
