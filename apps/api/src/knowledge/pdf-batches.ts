import { openAsBlob } from "node:fs";
import { appendFile, stat, truncate, writeFile } from "node:fs/promises";
import type { KnowledgeReadGap } from "@academy/contracts";
import { countEmbedded, describeEmbedded, type PictureDescriber } from "./pictures.js";
import type { Docling } from "./docling.js";
import type { FileLimits } from "./file-check.js";
import { pdfPageCount } from "./pdf-pages.js";
import { addGap, joinGaps, markPages, placeholders } from "./read-gaps.js";

/**
 * A long PDF read in batches of pages (ADR 0474): Docling is given `page_range` for 50 pages at a
 * time, each batch with its own deadline; its Markdown is appended to the document's file and is a
 * checkpoint, so a stop costs one batch. Pages past the most per file are counted, not read.
 */

/** Pages Docling reads in one call. */
export const PDF_BATCH = 50;
/** A batch's deadline: generous for scanned pages, which go through OCR. */
const BATCH_DEADLINE_MS = 20 * 60_000;

/** Where a batched reading stands: the next page and the Markdown file's size up to it. */
export interface PdfCheckpoint {
  next: number;
  bytes: number;
  /** Pictures described so far: the most per document holds across the batches. */
  described: number;
  /** What the batches so far couldn't read (ADR 0511). */
  gaps?: KnowledgeReadGap[];
}

export interface PdfBatchOptions {
  resume?: PdfCheckpoint | null;
  /** After each batch: where it stands, and the pages in all (for the progress). */
  onBatch?: (at: PdfCheckpoint, pages: number) => Promise<void>;
  describe?: { tenantId: string; describer: PictureDescriber; context: string } | null;
  /** To the reader for large files (ADR 0474). */
  large?: boolean;
}

export type PdfBatchOutcome = {
  markdownFile: string;
  cut: { reason: "limit_pages"; count: number } | null;
  gaps: KnowledgeReadGap[];
} | null;

/**
 * Reads a PDF in batches when it is longer than one batch; null when it isn't (or its pages can't be
 * counted): then it is read whole, as before.
 */
export async function pdfInBatches(
  docling: Docling,
  file: { path: string; name: string },
  limits: FileLimits,
  opts: PdfBatchOptions = {},
): Promise<PdfBatchOutcome> {
  const pages = await pdfPageCount(file.path);
  if (!pages || pages <= PDF_BATCH) return null;
  const last = Math.min(pages, limits.maxPdfPages);
  const out = `${file.path}.md`;
  // Going on: the file is cut back to where the last checkpoint stood (a batch after it may be half in).
  if (opts.resume) await truncate(out, opts.resume.bytes).catch(() => writeFile(out, "", { mode: 0o600 }));
  else await writeFile(out, "", { mode: 0o600 });
  const blob = await openAsBlob(file.path);
  let described = opts.resume?.described ?? 0;
  let gaps = opts.resume?.gaps ?? [];
  // A picture on many pages (a logo, a template's header) is described once for the whole document,
  // not once per batch (ADR 0541). After a stop it starts afresh: the map isn't in the checkpoint.
  const pictures = new Map<string, string>();
  for (let from = opts.resume?.next ?? 1; from <= last; from += PDF_BATCH) {
    const to = Math.min(last, from + PDF_BATCH - 1);
    const read = await docling.read(blob, file.name, {
      pageRange: [from, to],
      timeoutMs: BATCH_DEADLINE_MS,
      // Embedded also without a description: only so can icons and logos be told from knowledge (ADR 0529).
      pictures: true,
      large: opts.large,
      pageBreaks: true,
    });
    // Each batch's pages are known: its passages get their page, or the batch's pages (ADR 0511, 0529).
    const paged = markPages(read.markdown, {
      first: from,
      count: to - from + 1,
      unit: "page",
      failed: read.failedPages,
    });
    let markdown = paged.markdown;
    const batchGaps = addGap([...read.gaps], "pages_without_text", paged.withoutText);
    if (opts.describe && described < limits.maxPictures) {
      const d = opts.describe;
      const seen = await describeEmbedded(markdown, {
        tenantId: d.tenantId,
        context: d.context,
        describe: d.describer,
        max: limits.maxPictures - described,
        maxPixels: limits.maxImageMegapixels * 1_000_000,
        keep: null,
        seen: pictures,
      });
      markdown = seen.markdown;
      described += seen.described;
      addGap(batchGaps, "pictures_unread", seen.unread);
    }
    // Pictures not described (none set up, or past the most): counted, icons and logos aside (ADR 0529).
    const left = await countEmbedded(markdown, limits.maxImageMegapixels * 1_000_000);
    markdown = left.markdown;
    addGap(batchGaps, "pictures_unread", left.unread + placeholders(markdown));
    gaps = joinGaps(gaps, batchGaps);
    await appendFile(out, `${markdown}\n\n`);
    await opts.onBatch?.({ next: to + 1, bytes: (await stat(out)).size, described, gaps }, pages);
  }
  return { markdownFile: out, cut: pages > last ? { reason: "limit_pages", count: pages - last } : null, gaps };
}
