import type { RawData } from "ws";

/** Bytes a session keeps for a side that isn't ready yet (the browser's early messages, events for the provider). */
export const MAX_WAITING_BYTES = 2 * 1024 * 1024;
/** Messages, at most, beside the bytes. */
export const MAX_WAITING = 400;

export const sizeOf = (data: RawData | string): number =>
  typeof data === "string"
    ? Buffer.byteLength(data)
    : Array.isArray(data)
      ? data.reduce((n, b) => n + b.length, 0)
      : Buffer.isBuffer(data)
        ? data.length
        : data.byteLength;

/**
 * What waits for a side that isn't ready yet, capped by count and by bytes (ADR 0357). `push`
 * answers false once a cap is passed: the session then ends as stalled, it doesn't silently drop.
 */
export class Waiting<T> {
  readonly items: T[] = [];
  bytes = 0;
  constructor(
    private readonly maxBytes = MAX_WAITING_BYTES,
    private readonly maxItems = MAX_WAITING,
  ) {}
  push(item: T, size: number): boolean {
    if (this.items.length >= this.maxItems || this.bytes + size > this.maxBytes) return false;
    this.items.push(item);
    this.bytes += size;
    return true;
  }
  /** Everything waiting, in order; empty afterwards. */
  take(): T[] {
    this.bytes = 0;
    return this.items.splice(0);
  }
}

export type Early = Waiting<{ data: RawData; binary: boolean }>;
