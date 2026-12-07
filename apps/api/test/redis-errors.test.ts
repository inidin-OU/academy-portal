import { Redis } from "ioredis";
import { describe, expect, it } from "vitest";
import { watchRedis } from "../src/redis-errors.js";

/** ADR 0526: a Redis connection's errors, and its duplicates', reach the log once a minute each. */
describe("Redis connections that fail", () => {
  it("log their errors, a line per connection, the duplicates' too", async () => {
    const warned: { connection: string }[] = [];
    const log = { warn: (o: unknown) => void warned.push(o as { connection: string }) };
    // A port nothing listens on: every connect attempt fails at once.
    const opts = { lazyConnect: true, maxRetriesPerRequest: 0, retryStrategy: (n: number) => (n > 3 ? null : 5) };
    const conn = watchRedis(new Redis(6, "127.0.0.1", opts), log, "main");
    const copy = conn.duplicate();
    try {
      await expect(conn.connect()).rejects.toThrow();
      await expect(copy.connect()).rejects.toThrow();
      // Several attempts each, one line each within the minute; the copy is watched as well.
      expect(warned.map((w) => w.connection).sort()).toEqual(["main", "main (copy)"]);
      expect(copy.listenerCount("error")).toBe(1);
    } finally {
      conn.disconnect();
      copy.disconnect();
    }
  });
});
