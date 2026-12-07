import { setTimeout as sleep } from "node:timers/promises";
import type { KnowledgeReadGap } from "@academy/contracts";
import { ProviderError, providerCall } from "../integrations/http.js";
import { PAGE_BREAK, addGap } from "./read-gaps.js";

/** File types Docling reads (by extension). BMP is left out: pictures are drawn anew first, and the decoder knows no BMP (ADR 0394). */
export const DOCLING_TYPES = [
  "pdf",
  "docx",
  "pptx",
  "xlsx",
  "html",
  "htm",
  "csv",
  "adoc",
  "asciidoc",
  "png",
  "jpg",
  "jpeg",
  "tif",
  "tiff",
  "webp",
];
/** Plain text the portal takes as it is. */
export const TEXT_TYPES = ["md", "markdown", "txt"];

export const extensionOf = (name: string) => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? "";

interface Task {
  task_id: string;
  task_status: "pending" | "started" | "success" | "failure";
}
interface Result {
  document?: { md_content?: string | null };
  status?: "success" | "partial_success" | "skipped" | "failure";
  errors?: DoclingError[];
}

/** An error Docling reports; `page_no` (counted from 1) where it belongs to one page (ADR 0529). */
interface DoclingError {
  component_type?: string;
  module_name?: string;
  error_message?: string;
  page_no?: number | null;
}

/** Why Docling read nothing of a file (ADR 0511): its OCR failed, it is encrypted, or it can't be read. */
export class DoclingRefused extends ProviderError {
  constructor(
    message: string,
    readonly reason: "unreadable" | "ocr_failed" | "encrypted",
  ) {
    super("docling", 422, message);
  }
}

/** What Docling read: the Markdown, and what it said it couldn't read (a partial result, OCR errors). */
export interface DoclingRead {
  markdown: string;
  gaps: KnowledgeReadGap[];
  /** The pages its errors named (ADR 0529): they gave nothing, or not all of it. */
  failedPages: number[];
}

/**
 * docling-serve (https://github.com/docling-project/docling-serve), run next to the API: turns a
 * file into Markdown. The file is posted, never stored; Docling keeps a task's result only briefly.
 * Its address comes only from the operator's DOCLING_URL (usually 127.0.0.1), so it may be private;
 * redirects are refused so that this exception reaches no other address.
 */
const CALL = { allowPrivate: true, redirect: "error" } as const;

/**
 * How long Docling may take for a file of this size (ADR 0474): 15 minutes, 20 seconds more per MB
 * past the first 45, at most six hours.
 */
export const deadlineFor = (bytes: number) => Math.min(6 * 3600_000, Math.max(15 * 60_000, (bytes / 1048576) * 20_000));

export class Docling {
  constructor(
    private readonly opts: {
      url: string;
      apiKey: string | null;
      /** The reader for large files, with more memory (ADR 0474); null: large files go to `url` too. */
      largeUrl?: string | null;
      pollMs?: number;
      timeoutMs?: number;
    },
  ) {}

  /** Whether a reader for large files is set up. */
  get hasLarge(): boolean {
    return Boolean(this.opts.largeUrl);
  }

  private get auth(): Record<string, string> {
    return this.opts.apiKey ? { "x-api-key": this.opts.apiKey } : {};
  }

  /** `file`: its bytes, or a Blob of a file on disk (`openAsBlob`), which is posted without being read into memory. */
  async toMarkdown(file: Buffer | Blob, name: string, opts: ReadOptions = {}): Promise<string> {
    return (await this.read(file, name, opts)).markdown;
  }

  /** The Markdown and what Docling couldn't read of the file (ADR 0511): a partial result is no longer taken as whole. */
  async read(file: Buffer | Blob, name: string, opts: ReadOptions = {}): Promise<DoclingRead> {
    const base = opts.large && this.opts.largeUrl ? this.opts.largeUrl : this.opts.url;
    const timeoutMs = opts.timeoutMs ?? this.opts.timeoutMs ?? 15 * 60_000;
    const task = await providerCall<Task>("docling", `${base}/v1/convert/file/async`, this.auth, {
      ...CALL,
      raw: formOf(file, name, opts, timeoutMs),
      timeoutMs: 120_000,
    });
    const deadline = Date.now() + timeoutMs;
    let status = task.task_status;
    while (status === "pending" || status === "started") {
      if (Date.now() > deadline) throw new ProviderError("docling", 504, `reading ${name} took too long`);
      await sleep(this.opts.pollMs ?? 1500);
      status = (await providerCall<Task>("docling", `${base}/v1/status/poll/${task.task_id}`, this.auth, CALL))
        .task_status;
    }
    if (status === "failure") throw new DoclingRefused(`Docling could not read ${name}`, "unreadable");
    const result = await providerCall<Result>("docling", `${base}/v1/result/${task.task_id}`, this.auth, {
      ...CALL,
      timeoutMs: 120_000,
    });
    return markdownOf(result, name);
  }
}

interface ReadOptions {
  ocrLang?: string[];
  timeoutMs?: number;
  pictures?: boolean;
  /** The pages to read, from and to, counted from 1 (a PDF in batches, ADR 0474). */
  pageRange?: [number, number];
  /** To the reader for large files, where there is one. */
  large?: boolean;
  /** Page (and slide) breaks as PAGE_BREAK lines, for the places of the passages (ADR 0511). */
  pageBreaks?: boolean;
}

/** The request's form: the file and what Docling is to do with it. */
function formOf(file: Buffer | Blob, name: string, opts: ReadOptions, timeoutMs: number): FormData {
  const form = new FormData();
  form.append("files", Buffer.isBuffer(file) ? new Blob([new Uint8Array(file)]) : file, name);
  form.append("to_formats", "md");
  // Pictures as data URLs when they are to be described (ADR 0398), else placeholders.
  form.append("image_export_mode", opts.pictures ? "embedded" : "placeholder");
  form.append("do_ocr", "true");
  for (const lang of opts.ocrLang ?? []) form.append("ocr_lang", lang);
  if (opts.pageRange) for (const page of opts.pageRange) form.append("page_range", String(page));
  if (opts.pageBreaks) form.append("md_page_break_placeholder", PAGE_BREAK);
  // Docling stops a document itself past the deadline, rather than reading on for no one.
  form.append("document_timeout", String(Math.round(timeoutMs / 1000)));
  return form;
}

/** An error of an OCR model (EasyOcrModel, TesseractOcrModel, RapidOcrModel …). */
const ocrError = (e: DoclingError) => /ocr/i.test(e.module_name ?? "") || /\bocr\b/i.test(e.error_message ?? "");

/**
 * The Markdown of a result, or why there is none. A partial result (`partial_success`: a timeout, pages
 * that failed) is kept, with its errors as gaps: OCR errors as `ocr_failed`, the rest `reader_partial`,
 * each with the pages its errors named (`page_no`, ADR 0529; Docling versions without it name none).
 */
function markdownOf(result: Result, name: string): DoclingRead {
  const errors = result.errors ?? [];
  if (result.status === "failure" || result.status === "skipped" || typeof result.document?.md_content !== "string") {
    const why = errors
      .map((e) => e.error_message)
      .filter(Boolean)
      .join("; ");
    const reason = /password|encrypt/i.test(why) ? "encrypted" : errors.some(ocrError) ? "ocr_failed" : "unreadable";
    throw new DoclingRefused(`Docling could not read ${name}${why ? `: ${why}` : ""}`, reason);
  }
  const gaps: KnowledgeReadGap[] = [];
  const failedPages = pagesOf(errors);
  if (result.status === "partial_success") {
    const ocr = errors.filter(ocrError);
    const other = errors.filter((e) => !ocrError(e));
    addGap(gaps, "ocr_failed", ocr.length, pagesOf(ocr));
    addGap(gaps, "reader_partial", other.length || (ocr.length ? 0 : 1), pagesOf(other));
  }
  return { markdown: result.document.md_content, gaps, failedPages };
}

/** The pages errors name, each once. */
function pagesOf(errors: DoclingError[]): number[] {
  const pages = errors.map((e) => e.page_no).filter((n): n is number => Number.isInteger(n) && (n as number) > 0);
  return [...new Set(pages)].sort((a, b) => a - b);
}

/** The document reader the operator set up (DOCLING_URL), or none. */
export const doclingFrom = (k: {
  doclingUrl: string | null;
  doclingApiKey: string | null;
  doclingLargeUrl?: string | null;
}) =>
  k.doclingUrl
    ? new Docling({ url: k.doclingUrl, apiKey: k.doclingApiKey, largeUrl: k.doclingLargeUrl ?? null })
    : null;
