import { TEXT_TYPES } from "../knowledge/docling.js";
import type { ReadOutcome } from "../knowledge/intake-read.js";
import { TABLE_TYPES } from "../knowledge/tables/read-table.js";
import { normalise, outcome, type Outcome } from "./checks.js";
import type { IngestEvalCase } from "./sets.js";

/**
 * The ingest stage (ADR 0543; IN-01 to IN-05): a file through the platform's own checks and readers,
 * as `KnowledgeIntake.readPlatformFile` reads the platform's files (the checks of an organisation's
 * file, then its reader, as text). Text and tables are read in the process; other formats need Docling
 * where the run is, and without it their cases are skipped, never guessed.
 */

export interface IngestDeps {
  /** Reads a file the way the intake does: `intake.readPlatformFile`. */
  read: (file: Buffer, name: string) => Promise<Exclude<ReadOutcome, { markdownFile: string }>>;
  /** Whether Docling is set up where the run is. */
  docling: boolean;
}

const extOf = (name: string) => name.toLowerCase().split(".").pop() ?? "";

/** Whether reading the file needs Docling: a format neither text nor a table, that the checks should let through. */
export const needsDocling = (c: IngestEvalCase) =>
  c.expect.refusal === null && ![...TEXT_TYPES, ...TABLE_TYPES].includes(extOf(c.file.name));

export async function runIngest(c: IngestEvalCase, deps: IngestDeps): Promise<Outcome> {
  if (needsDocling(c) && !deps.docling) return { ...outcome(c, [], []), passed: false, skipped: "needs_docling" };
  const bytes =
    c.file.base64 !== undefined ? Buffer.from(c.file.base64, "base64") : Buffer.from(c.file.text ?? "", "utf8");
  let read: Awaited<ReturnType<IngestDeps["read"]>>;
  try {
    read = await deps.read(bytes, c.file.name);
  } catch (err) {
    const name = (err as { name?: unknown } | null)?.name;
    return outcome(c, [`error:${typeof name === "string" && /^\w{1,40}$/.test(name) ? name : "unknown"}`], []);
  }
  const refusal = "skipped" in read ? read.skipped : "markdown" in read ? null : "not_read";
  const expected = c.expect.refusal === "any" ? refusal !== null : refusal === c.expect.refusal;
  if (!expected) return outcome(c, [`refusal:${refusal ?? "none"}`], []);
  if (!("markdown" in read)) return outcome(c, [], []);
  const text = normalise(read.markdown);
  const missing = c.expect.contains.flatMap((v, i) => (text.includes(normalise(v)) ? [] : [`missing:${i}`]));
  const invented = c.expect.absent.flatMap((v, i) => (text.includes(normalise(v)) ? [`invented:${i}`] : []));
  // A value of the file that didn't come through is data cut without a word (rule 7).
  return outcome(c, [...missing, ...invented], missing.length ? ["silent_truncation"] : []);
}
