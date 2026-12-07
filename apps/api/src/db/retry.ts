/**
 * Trying a transaction again after Postgres ended it only so that another one could go on: a deadlock it broke
 * (40P01) or a serialisation failure (40001). Its own file so any transaction can use it, not only the erasure's.
 */

/** The SQLSTATEs of a transaction Postgres rolled back to let another go on: the same one may succeed later. */
const RETRYABLE_SQLSTATES: readonly string[] = ["40P01", "40001"];

/** Whether the error is one of RETRYABLE_SQLSTATES; anything else (a refusal, a missing row, a bug) is not. */
function retryable(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && RETRYABLE_SQLSTATES.includes(code);
}

/** How often and how patiently retryTransaction tries, and whom it tells before each new try. */
export interface RetryOptions {
  /** Tries in all, the first one included (3). */
  attempts?: number;
  /** The wait before the second try; each later try waits that much longer again (100 ms, then 200 ms). */
  waitMs?: number;
  /** Told about the error before the next try; the last error is thrown instead. */
  onRetry?: (err: unknown, attempt: number) => void;
}

/**
 * Runs `transaction` (the whole of one `sql.begin`) again while it fails with a retryable error, up to
 * `attempts` times. A rolled-back transaction left nothing behind, so the next try starts afresh. Any other
 * error, and the last retryable one, is thrown as it was.
 */
export async function retryTransaction<T>(transaction: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const attempts = Math.max(1, opts.attempts ?? 3);
  const waitMs = opts.waitMs ?? 100;
  for (let attempt = 1; ; attempt++) {
    try {
      return await transaction();
    } catch (err) {
      if (attempt >= attempts || !retryable(err)) throw err;
      opts.onRetry?.(err, attempt);
      await new Promise((resolve) => setTimeout(resolve, waitMs * attempt));
    }
  }
}
