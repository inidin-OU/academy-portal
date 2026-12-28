/**
 * The portal's errors as events (ADR 0667): every `error` and `fatal` line of the API, its workers and the course
 * factory goes to the admin console's events store (`platform.ops_event_report`, the console's migration 0054) as
 * well as to the journal. In-process and batched: an error is counted with the others of its kind (its fingerprint)
 * and written every few seconds, so a request never waits for it and a burst of the same error is one row. Writing
 * never throws; what can't be written stays in the journal, and a warning (never an error, which would come back
 * here) says so. Without the console's schema (a Docker installation before the console) nothing is written.
 *
 * A fatal error ends the process before a batch could go: it is noted in a file at once and written at the next
 * flush, also after the restart.
 */
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Sql } from "../db/client.js";
import type { OpsEvent } from "../http/log-redaction.js";

/** How often the batch goes, and how many kinds of error it holds at most; more are counted as dropped. */
const FLUSH_MS = 5000;
const MAX_KINDS = 200;
/** Organisations remembered per kind and batch: enough to say who is affected. */
const MAX_TENANTS = 20;
/** How long the store is taken as missing once it was (the console not installed yet). */
const MISSING_MS = 10 * 60_000;
/** The file fatal errors are noted in until they are written. */
const CRASH_FILE = "ops-fatal.jsonl";

/** One kind of error in the batch: its last occurrence, how often it came and the organisations it touched. */
interface Pending {
  event: OpsEvent;
  count: number;
  tenants: Set<string>;
}

/** One entry of a report: the event with its count and organisations, as `platform.ops_event_report` takes it. */
export type ReportedEvent = OpsEvent & { count: number; tenants: string[] };

/**
 * Writes a batch of events through the console's function; the number it kept. Its own checks drop what doesn't
 * fit (ADR 0667 of the portal, migration 0054 of the console).
 */
export async function reportEvents(sql: Sql, events: readonly ReportedEvent[]): Promise<number> {
  if (!events.length) return 0;
  const [row] = await sql<{ kept: number | null }[]>`
    select platform.ops_event_report(${JSON.stringify(events)}::text::jsonb) as kept`;
  return row?.kept ?? 0;
}

/** Whether the console's events store is there (its function, read from the catalog). */
async function storeThere(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ there: boolean }[]>`
    select to_regprocedure('platform.ops_event_report(jsonb)') is not null as there`;
  return Boolean(row?.there);
}

/** The batches of the portal's events: `record` from the logger's hook, written by a timer once attached. */
export class EventRecorder {
  private pending = new Map<string, Pending>();
  private dropped = 0;
  private sql: Sql | null = null;
  private warn: (obj: object, msg: string) => void = () => undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  private missingUntil = 0;

  /** `crashDir`: where fatal errors are noted until written (the API's storage folder); none in tests. */
  constructor(private readonly crashDir?: string) {}

  /** Takes one event: counted with its kind until the next batch. Never throws and never waits. */
  readonly record = (event: OpsEvent): void => {
    if (event.level === "fatal" && this.crashDir) this.noteCrash(this.crashDir, event);
    else this.add(event, 1, event.tenant ? [event.tenant] : []);
    this.schedule();
  };

  /**
   * Takes an event a browser or the learning app reported (logging/client-errors.ts), `count` times: counted with its
   * kind, never noted as this process's crash. Never throws and never waits.
   */
  readonly recordClient = (event: OpsEvent, count = 1): void => {
    this.add(event, Math.max(1, Math.floor(count)), event.tenant ? [event.tenant] : []);
    this.schedule();
  };

  /** Starts writing to this database; `warn` says when a batch couldn't be written. */
  attach(sql: Sql, warn: (obj: object, msg: string) => void): void {
    this.sql = sql;
    this.warn = warn;
    this.schedule(true);
  }

  /** Writes what is waiting now (also the fatal errors noted before), one batch at a time. */
  flush(): Promise<void> {
    this.flushing ??= this.write().finally(() => (this.flushing = null));
    return this.flushing;
  }

  /** Stops the timer and writes what is left (the API's shutdown). */
  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.flush();
    this.sql = null;
  }

  private add(event: OpsEvent, count: number, tenants: readonly string[]): void {
    const p = this.pending.get(event.fingerprint);
    if (!p && this.pending.size >= MAX_KINDS) {
      this.dropped += count;
      return;
    }
    const entry = p ?? { event, count: 0, tenants: new Set<string>() };
    entry.event = event;
    entry.count += count;
    for (const t of tenants) if (entry.tenants.size < MAX_TENANTS) entry.tenants.add(t);
    this.pending.set(event.fingerprint, entry);
  }

  private schedule(now = false): void {
    if (this.timer || !this.sql) return;
    if (!now && this.pending.size === 0) return;
    this.timer = setTimeout(
      () => {
        this.timer = null;
        void this.flush();
      },
      now ? 0 : FLUSH_MS,
    );
    this.timer.unref?.();
  }

  /** Notes a fatal error in its file at once: the process may end before the next batch. */
  private noteCrash(dir: string, event: OpsEvent): void {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      appendFileSync(join(dir, CRASH_FILE), `${JSON.stringify(event)}\n`, { mode: 0o600 });
    } catch {
      // Without its folder the fatal error is still in the journal; it is only kept in memory here.
      this.add(event, 1, event.tenant ? [event.tenant] : []);
    }
  }

  /** The fatal errors noted before, taken out of their file (at most the last 50). */
  private takeCrashes(): void {
    if (!this.crashDir) return;
    const file = join(this.crashDir, CRASH_FILE);
    const taken = `${file}.taking`;
    let text = "";
    try {
      renameSync(file, taken);
      text = readFileSync(taken, "utf8");
      rmSync(taken, { force: true });
    } catch {
      return;
    }
    for (const line of text.split("\n").filter(Boolean).slice(-50)) {
      try {
        const e = JSON.parse(line) as OpsEvent;
        if (typeof e.fingerprint === "string") this.add(e, 1, e.tenant ? [e.tenant] : []);
      } catch {
        // A line cut off by the crash itself: nothing to write.
      }
    }
  }

  private async write(): Promise<void> {
    const sql = this.sql;
    if (!sql) return;
    this.takeCrashes();
    const batch = [...this.pending.values()];
    const dropped = this.dropped;
    this.pending.clear();
    this.dropped = 0;
    if (!batch.length) return;
    try {
      if (Date.now() < this.missingUntil) return;
      if (!(await storeThere(sql))) {
        this.missingUntil = Date.now() + MISSING_MS;
        return;
      }
      const events = batch.map((p): ReportedEvent => ({ ...p.event, count: p.count, tenants: [...p.tenants] }));
      const kept = await reportEvents(sql, events);
      if (kept < events.length || dropped)
        this.warn({ events: events.length, kept, dropped }, "some error events were not kept: see the journal");
    } catch (err) {
      this.warn({ err, events: batch.length }, "the error events couldn't be written: they are in the journal only");
    }
  }
}
