// The knowledge intake: received files wait in a folder, are read in turn and their passages stored.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withTenant } from "../db/client.js";
import type { KnowledgeReadGap } from "@academy/contracts";
import { ProviderError } from "../integrations/http.js";
import { audit } from "../compliance/audit.js";
import {
  claimJob,
  dropLostJobs,
  expireParts,
  filesInUse,
  finishJob,
  jobsWaiting,
  queueJob,
  retryJob,
  saveCheckpoint,
  showProgress,
  type IntakeJob,
} from "./intake-jobs.js";
import { DoclingRefused } from "./docling.js";
import { readReceived, sizeOf, type ReadDeps, type ReadOutcome, type ReaderCut } from "./intake-read.js";
import type { PdfCheckpoint } from "./pdf-batches.js";
import { fileLines, textLines } from "./markdown-stream.js";
import { storePassages, type StoreCheckpoint } from "./passage-store.js";
import type { PictureDescriber } from "./pictures.js";
import type { RecordingTranscriber } from "./recordings.js";
import { inRegionOf } from "../ai/region.js";
import { debugIgnored, failedWith } from "../logging/ignored.js";

export type { ReadOutcome } from "./intake-read.js";

/**
 * Where received files wait for their reading (ACADEMY_INTAKE_DIR; the installer puts it on the
 * data disk, since a file may be gigabytes: ADR 0472). Test runs keep theirs apart.
 */
export const intakeDir = () => process.env.ACADEMY_INTAKE_DIR ?? join(tmpdir(), "academy-knowledge");

/** A failed reading is tried this often (from its checkpoint) before the document waits for its source again. */
const MAX_ATTEMPTS = 3;
const POLL_MS = 5000;

/**
 * Takes in a document's content (ADR 0016, 0472): Markdown as it comes, files through Docling. A
 * received file is a durable job of the node that received it: read there, its passages written in
 * blocks with a checkpoint, the file deleted once they are in. A restart goes on where it stopped;
 * a file lost with its node makes the document wait for its content again (the connector sends it
 * on its next sync).
 */
export class KnowledgeIntake {
  private running = 0;
  private readonly queued = new Set<Promise<unknown>>();
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private platformRunning = 0;
  private readonly platformQueue: (() => Promise<void>)[] = [];
  private describer: PictureDescriber | null = null;
  private transcriber: RecordingTranscriber | null = null;

  constructor(private readonly deps: ReadDeps & { concurrency?: number }) {}

  /** Pictures are described from now on, by the organisation's model (set once the AI gateway is up; ADR 0398). */
  describePicturesWith(describe: PictureDescriber | null): void {
    this.describer = describe;
  }

  /** Recordings are transcribed from now on, by the organisation's own speech recognition (ADR 0399). */
  transcribeRecordingsWith(transcribe: RecordingTranscriber | null): void {
    this.transcriber = transcribe;
  }

  get readsFiles(): boolean {
    return this.deps.docling !== null;
  }

  private get concurrency(): number {
    return this.deps.concurrency ?? 3;
  }

  private get context() {
    return { deps: this.deps, describer: this.describer, transcriber: this.transcriber, dir: intakeDir() };
  }

  /**
   * Stores Markdown that came as text (a connector's, a transcript), sealed and in blocks (ADR
   * 0472). Unchanged content keeps its analysis.
   */
  async storeMarkdown(
    tenantId: string,
    documentId: string,
    markdown: string,
    language?: string,
  ): Promise<"stored" | "unchanged" | "empty"> {
    const result = await storePassages(this.deps, tenantId, documentId, () => textLines(markdown), { language });
    // A newer intake took the document over: what it stores counts.
    return result === "superseded" ? "stored" : result;
  }

  /**
   * Reads one of the platform's own files for the course factory (ADR 0404), through the same
   * checks as an organisation's: written to the intake folder, read, and deleted whatever happens,
   * with any text a reader wrote next to it.
   * Text only (no pictures described, no recordings heard). Waits its turn with the other such files.
   */
  readPlatformFile(file: Buffer, name: string): Promise<Exclude<ReadOutcome, { markdownFile: string }>> {
    return new Promise((resolve, reject) => {
      this.platformQueue.push(async () => {
        const dir = intakeDir();
        const id = createHash("sha256").update(file).digest("hex").slice(0, 16);
        const path = join(dir, `platform-${id}-${Date.now()}`);
        // The caller hears back only once nothing of the file is left.
        let answer = () => {};
        try {
          await mkdir(dir, { recursive: true, mode: 0o700 });
          await writeFile(path, file, { mode: 0o600 });
          const out = await readReceived(
            this.context,
            { tenantId: null, path, name },
            { platformFile: name },
            { asText: true },
          );
          const read = "markdownFile" in out ? { markdown: await readFile(out.markdownFile, "utf8") } : out;
          answer = () => resolve(read);
        } catch (err) {
          answer = () => reject(err);
        } finally {
          // A reader's text of it (a table's, written next to it as <path>.md) goes too: nothing of the file is kept.
          await Promise.all(
            [path, `${path}.md`].map((p) =>
              rm(p, { force: true }).catch(
                debugIgnored("knowledge.file-remove", "a read file that can't be removed is swept at the next start"),
              ),
            ),
          );
          answer();
        }
      });
      this.pumpPlatform();
    });
  }

  private pumpPlatform() {
    while (this.platformRunning < 2 && this.platformQueue.length) {
      const job = this.platformQueue.shift()!;
      this.platformRunning++;
      void job().finally(() => {
        this.platformRunning--;
        this.pumpPlatform();
      });
    }
  }

  /** Queues a received file for reading on this node; the file is deleted once read, whatever happens. */
  readFile(tenantId: string, documentId: string, path: string, name: string): void {
    const queued = queueJob(this.deps.sql, { tenantId, documentId, path, name })
      .then(async (replaced) => {
        if (replaced) await rm(replaced, { force: true });
        await withTenant(
          this.deps.sql,
          { tenantId },
          (tx) =>
            tx`update knowledge_documents set status = 'processing', status_reason = null, updated_at = now() where id = ${documentId}`,
        );
        this.pump();
      })
      .catch(async (err: unknown) => {
        this.deps.log.warn({ err, documentId }, "knowledge: a received file could not be queued");
        await rm(path, { force: true });
      });
    this.queued.add(queued);
    void queued.finally(() => this.queued.delete(queued));
  }

  /** Takes a job while a reader is free: this node's, fairly across organisations; then the next. */
  private pump(): void {
    if (this.stopped || this.running >= this.concurrency) return;
    this.running++;
    void claimJob(this.deps.sql, Math.max(1, this.concurrency - 1))
      .then(async (job) => {
        if (!job) return false;
        // The next free reader asks as soon as this one has its job.
        this.pumpLater();
        await inRegionOf(this.deps.sql, job.tenantId, () => this.run(job));
        return true;
      })
      .catch((err: unknown) => {
        this.deps.log.warn({ err }, "knowledge: an intake job failed");
        return false;
      })
      .then((worked) => {
        this.running--;
        if (worked) this.pump();
      });
  }

  private pumpLater(): void {
    setImmediate(() => this.pump());
  }

  private async run(job: IntakeJob): Promise<void> {
    const { tenantId, documentId } = job;
    try {
      let stored = job.checkpoint?.store ?? null;
      let file = typeof job.checkpoint?.markdownFile === "string" ? job.checkpoint.markdownFile : null;
      let language = typeof job.checkpoint?.language === "string" ? job.checkpoint.language : undefined;
      let readerCut = (job.checkpoint?.readerCut as ReaderCut | undefined) ?? undefined;
      let gaps = (job.checkpoint?.gaps as KnowledgeReadGap[] | undefined) ?? [];
      if (!file) {
        // Every way in is checked here too, whoever queued the file.
        const read = await readReceived(
          this.context,
          { tenantId, path: job.path, name: job.name, documentId },
          { documentId },
          { pdf: this.pdfBatches(job) },
        );
        if (!("markdown" in read) && !("markdownFile" in read)) return await this.settle(job, read);
        if ("markdown" in read) {
          file = `${job.path}.md`;
          await writeFile(file, read.markdown, { mode: 0o600 });
        } else {
          file = read.markdownFile;
          readerCut = read.readerCut;
          gaps = read.gaps ?? [];
        }
        language = read.language;
        stored = null;
        await saveCheckpoint(this.deps.sql, job, { markdownFile: file, language, readerCut, gaps });
      }
      const source = file;
      await storePassages(this.deps, tenantId, documentId, (from) => fileLines(source, from), {
        language,
        readerCut,
        gaps,
        resume: stored,
        total: await sizeOf(source),
        checkpoint: (store: StoreCheckpoint) =>
          saveCheckpoint(this.deps.sql, job, { markdownFile: source, language, readerCut, gaps, store }),
      });
      await this.done(job, source);
    } catch (err) {
      await this.failed(job, err);
    }
  }

  /** A long PDF's batches go on from the job's checkpoint, and each one is the next checkpoint and shows (ADR 0474). */
  private pdfBatches(job: IntakeJob) {
    return {
      resume: (job.checkpoint?.pdf as PdfCheckpoint | undefined) ?? null,
      onBatch: async (pdf: PdfCheckpoint, pages: number) => {
        await saveCheckpoint(this.deps.sql, job, { pdf });
        await showProgress(this.deps.sql, job, { unit: "pages", done: pdf.next - 1, total: pages });
      },
    };
  }

  /** A file that wasn't read: why, and the job is over. */
  private async settle(job: IntakeJob, read: ReadOutcome): Promise<void> {
    const { tenantId, documentId } = job;
    await withTenant(this.deps.sql, { tenantId }, async (tx) => {
      if ("malware" in read) {
        await tx`update knowledge_documents set status = 'failed', status_reason = 'malware_found', progress = null, updated_at = now() where id = ${documentId}`;
        await audit(tx, {
          tenantId,
          actorId: null,
          action: "knowledge.document_malware",
          target: `knowledge_document:${documentId}`,
          details: { signature: read.malware },
        });
        return;
      }
      const again = "retry" in read;
      const reason = "retry" in read ? read.retry : "skipped" in read ? read.skipped : "";
      await tx`
        update knowledge_documents set status = ${again ? "awaiting_content" : "skipped"}, status_reason = ${reason}, progress = null,
          etag = case when ${again} then '' else etag end, updated_at = now()
        where id = ${documentId}
      `;
    });
    await this.done(job);
  }

  private async done(job: IntakeJob, markdownFile?: string): Promise<void> {
    await finishJob(this.deps.sql, job);
    await rm(job.path, { force: true });
    await rm(`${job.path}.md`, { force: true });
    if (markdownFile) await rm(markdownFile, { force: true });
  }

  /**
   * A file Docling can't read stays out until it changes; anything else is tried again from its
   * checkpoint, and after MAX_ATTEMPTS the document waits for its source again.
   */
  private async failed(job: IntakeJob, err: unknown): Promise<void> {
    const unreadable = err instanceof ProviderError && err.status === 422;
    // Why Docling read nothing (ADR 0511): its OCR failed, the file is encrypted, or it can't be read.
    const why = err instanceof DoclingRefused ? err.reason : "unreadable";
    this.deps.log.warn({ err, documentId: job.documentId, attempt: job.attempts }, "knowledge: reading a file failed");
    if (!unreadable && job.attempts < MAX_ATTEMPTS) {
      await retryJob(this.deps.sql, job, 60 * 2 ** job.attempts).catch(
        failedWith("knowledge.intake-retry", "a knowledge file's next read couldn't be planned", undefined, {
          log: this.deps.log,
          fields: { documentId: job.documentId },
        }),
      );
      return;
    }
    await withTenant(
      this.deps.sql,
      { tenantId: job.tenantId },
      (tx) => tx`
        update knowledge_documents set status = ${unreadable ? "failed" : "awaiting_content"}, status_reason = ${unreadable ? why : "reader_unavailable"},
          etag = case when ${unreadable} then etag else '' end, progress = null, intake_token = null, updated_at = now(),
          -- A confirmed copy-protected PDF that needs a password to open isn't one that was read (ADR 0534).
          copy_protected = copy_protected and ${why !== "encrypted"}
        where id = ${job.documentId}
      `,
    ).catch(
      failedWith("knowledge.intake-status", "a knowledge document's failed read couldn't be noted on it", undefined, {
        log: this.deps.log,
        fields: { documentId: job.documentId },
      }),
    );
    await this.done(job).catch(
      failedWith("knowledge.intake-done", "a failed knowledge read's job couldn't be ended", undefined, {
        log: this.deps.log,
        fields: { documentId: job.documentId },
      }),
    );
  }

  /**
   * At start: removes files no job of this node needs, lets the documents of jobs whose file is gone
   * wait for their source again, and goes on with the rest; then looks for due jobs every few seconds.
   */
  async resume(): Promise<void> {
    const dir = intakeDir();
    const inUse = await filesInUse(this.deps.sql);
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const name of names) {
      const path = join(dir, name);
      if (inUse.has(path) || inUse.has(path.replace(/\.md$/, ""))) continue;
      const info = await stat(path).catch(
        debugIgnored("knowledge.sweep-stat", "a file that is gone meanwhile is not swept", null),
      );
      if (info && Date.now() - info.mtimeMs > 60 * 60_000) await rm(path, { recursive: true, force: true });
    }
    const present = new Set(names.map((n) => join(dir, n)));
    await dropLostJobs(
      this.deps.sql,
      [...inUse].filter((p) => !present.has(p)),
    );
    this.stopped = false;
    let ticks = 0;
    const tick = () => {
      this.pump();
      // Once a minute: half uploads in parts past their 24 hours go (ADR 0475).
      if (ticks++ % 12 === 0)
        void expireParts(this.deps.sql).catch((err: unknown) =>
          this.deps.log.warn({ err }, "knowledge: expired uploads could not be removed"),
        );
      this.timer = setTimeout(tick, POLL_MS);
      this.timer.unref();
    };
    tick();
  }

  /**
   * Stops taking jobs; those running finish their block and go on after the next start. (Its timer
   * keeps no process alive, so a shutdown needn't call it.)
   */
  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Resolves once every received file of this node is read (tests, shutdown). */
  async idle(): Promise<void> {
    for (;;) {
      await Promise.all(this.queued);
      if (!this.running && !this.platformRunning && !this.platformQueue.length) {
        if (!(await jobsWaiting(this.deps.sql))) return;
        this.pump();
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}
