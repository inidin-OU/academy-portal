/**
 * Failures the code ignores on purpose, said in the log (ADR 0667). A `.catch` that drops its
 * error leaves no trace; this module's handlers keep the fallback the call site needs and write one line in the
 * common format first: a stable `code` (`ignored.<key>`), the reason and the error. The console's events store groups
 * the lines by that code. Each code speaks at most once per ten minutes, with the number of the ones left out since,
 * so a failure in a loop is one line, not thousands. A handler never throws.
 *
 *   .catch(warnIgnored("kits.lab-environment", "a topic shows no lab when its environment can't be read", null))
 *   .catch(debugIgnored("labs.stop", "the container may be gone already"))
 *
 * `warn` is for what someone may want to look at when it piles up; `debug` for what is truly expected; unreadBody for
 * an outside service's answer whose body isn't JSON. A failure the caller must know about is not ignored: it is passed
 * on, noted on its job, or said at `error` with reportFailure / failedWith (code `failed.<key>`), which makes it an
 * event of its own.
 * scripts/swallow-check.mjs keeps new silent catches out of apps/api/src.
 */

/** A level's method of a logger: pino's, Fastify's or a service's. */
type LevelFn = (obj: object, msg: string) => void;

/** The logger a line goes to; a service's may have only some levels: the API's logger writes the others. */
export interface IgnoredLog {
  error?: LevelFn;
  warn?: LevelFn;
  debug?: LevelFn;
}

/** How long a code stays quiet after it spoke, here and in the mail's bookkeeping (mail/mail-log.ts). */
export const QUIET_MS = 10 * 60_000;

/** At most once per key and period: `take` says whether a key may speak now, and how many were left out since. */
export class Throttle {
  private readonly at = new Map<string, { last: number; left: number }>();
  constructor(private readonly ms = QUIET_MS) {}

  /** The number left out since the key last spoke when it may speak now (0 the first time); else null. */
  take(key: string, now = Date.now()): number | null {
    const seen = this.at.get(key);
    if (seen && now - seen.last < this.ms) {
      seen.left += 1;
      return null;
    }
    this.at.set(key, { last: now, left: 0 });
    return seen?.left ?? 0;
  }
}

/** Where a key must fit: the code of a log line is at most 64 characters (log-redaction.ts). */
const KEY = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/;

/** The API's logger, for handlers given none or one without their level. */
let fallbackLog: IgnoredLog | null = null;
/** One throttle for all handlers: their codes are fixed in the code, so the map stays small. */
const throttle = new Throttle();

/**
 * The logger of the handlers that weren't given one: the API's, set once at its start (main.ts). Without it (tests,
 * the command-line tools) the handlers only return their fallback.
 */
export function setIgnoredLog(log: IgnoredLog | null): void {
  fallbackLog = log;
}

/** The method of `level` of the given logger, else of the API's (setIgnoredLog); none in tests. */
function writer(level: "error" | "warn" | "debug", log: IgnoredLog | undefined): LevelFn | null {
  const own = log?.[level];
  if (own && log) return own.bind(log);
  const fallback = fallbackLog?.[level];
  return fallback && fallbackLog ? fallback.bind(fallbackLog) : null;
}

/** What a handler takes besides its key, reason and fallback: another logger, and fields for the line (a job's id). */
export interface IgnoredOptions {
  log?: IgnoredLog | undefined;
  fields?: Record<string, unknown>;
}

function handler<T>(level: "warn" | "debug", key: string, why: string, value: T, opts?: IgnoredOptions) {
  const code = `ignored.${key}`;
  return (err: unknown): T => {
    try {
      const left = throttle.take(code);
      const write = writer(level, opts?.log);
      if (left !== null && write) write({ ...opts?.fields, err, code, ...(left ? { left } : {}) }, `ignored: ${why}`);
    } catch {
      // A logger that throws must not turn the ignored failure into a thrown one: the fallback still goes back.
    }
    return value;
  };
}

/** Checks a key once, where the handler is made: a wrong one is a programming error, not a runtime one. */
function checked(key: string): string {
  if (!KEY.test(key) || key.length > 56) throw new Error(`ignored: the key "${key}" is not a short dotted name`);
  return key;
}

/**
 * A `.catch` handler for a failure that may be ignored but should be seen when it piles up: a warning with the
 * code `ignored.<key>` and `why`, then `value` (undefined when left out) as the promise's result.
 */
export function warnIgnored<T = undefined>(key: string, why: string, value?: T, opts?: IgnoredOptions) {
  return handler("warn", checked(key), why, value as T, opts);
}

/** As warnIgnored, at `debug`: for a failure that is the expected case (a cancel of what has ended, a cache miss). */
export function debugIgnored<T = undefined>(key: string, why: string, value?: T, opts?: IgnoredOptions) {
  return handler("debug", checked(key), why, value as T, opts);
}

/**
 * For the body of an outside service's answer that can't be read or isn't JSON (an error page, a cut connection):
 * `value` instead, at `debug` with the code `ignored.<area>.body`. The answer's status says what went wrong.
 *
 *   const out = (await res.json().catch(unreadBody("payments.stripe", {}))) as Obj;
 */
export function unreadBody<T>(area: string, value: T, opts?: IgnoredOptions) {
  return debugIgnored(
    `${area}.body`,
    "an answer's body couldn't be read: its status tells what went wrong",
    value,
    opts,
  );
}

/**
 * Says a failure that is handled but must be seen, at `error`: the line becomes an event in the console's store (ADR
 * 0667), with the code `failed.<key>`. Not throttled: the store counts each one. Never throws.
 */
export function reportFailure(key: string, why: string, err: unknown, opts?: IgnoredOptions): void {
  try {
    writer("error", opts?.log)?.({ ...opts?.fields, err, code: `failed.${key}` }, why);
  } catch {
    // As in handler(): the failure was handled by the caller, the line is only lost.
  }
}

/** A `.catch` handler that reports the failure at `error` (reportFailure) and gives back `value` to go on with. */
export function failedWith<T = undefined>(key: string, why: string, value?: T, opts?: IgnoredOptions) {
  checked(key);
  return (err: unknown): T => {
    reportFailure(key, why, err, opts);
    return value as T;
  };
}

/** A live update through Redis that didn't go out (RealtimeHub.publish): the pages catch up when they load again. */
export const ignorePublishFailure = warnIgnored(
  "realtime.publish",
  "a live update is lost while Redis is away: pages catch up when they load again",
);

/** A file of the store that couldn't be deleted (a clean-up after a failure, an old version): it stays behind. */
export const ignoreDeleteFailure = warnIgnored(
  "storage.delete",
  "a file that can't be deleted stays behind in the store",
);

/** An answer's body that is dropped unread: cancelling it fails once its connection is gone, which is no matter. */
export const ignoreCancelFailure = debugIgnored(
  "http.body-cancel",
  "dropping an answer's body fails once its connection is gone",
);
