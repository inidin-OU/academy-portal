import type { Readable, Writable } from "node:stream";

/**
 * `from.pipe(to)` that passes the source's error on (ADR 0519). pipe() alone doesn't: a source that
 * fails (a network drop mid-download, a client that aborts an upload) emits its error with no listener,
 * which ends the process, and `to` never ends, so whoever reads it waits for ever. Here the error
 * destroys `to` with it, and whoever reads `to` (a pipeline, a store) rejects with that error.
 */
export function pipeOn<T extends Writable>(from: Readable, to: T): T {
  from.on("error", (err) => to.destroy(err));
  return from.pipe(to);
}

/**
 * Keeps a stream's error from ending the process while nobody listens yet (ADR 0519): for a stream
 * that is handed on after an `await`. The error stays on the stream (`errored`), and a pipeline that
 * takes it later still rejects with it.
 */
export function holdErrors<T extends Readable | Writable>(stream: T): T {
  stream.on("error", () => undefined);
  return stream;
}
