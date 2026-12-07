/** In-memory synthetic keys verify cleanup independently of any real KMS or tenant data. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { KeyCache } from "../src/crypto/key-cache.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("plaintext key cache", () => {
  it("erases private bytes at expiry without reading that key again", () => {
    vi.useFakeTimers();
    const cache = new KeyCache();
    const original = Buffer.from([1, 2]);
    cache.set("a", { key: original, until: Date.now() + 20 });
    const inUse = cache.get("a")?.key;
    const erase = vi.spyOn(Buffer.prototype, "fill");
    vi.advanceTimersByTime(20);
    expect(erase).toHaveBeenCalledWith(0);
    expect(cache.get("a")).toBeUndefined();
    expect(inUse).toEqual(Buffer.from([1, 2]));
    expect(original).toEqual(inUse);
  });

  it("bounds distinct entries, replaces timers and leaves active operations intact", () => {
    vi.useFakeTimers();
    const cache = new KeyCache(() => Date.now(), 2);
    const put = (name: string, n: number, ms: number) =>
      cache.set(name, { key: Buffer.from([n]), until: Date.now() + ms });
    put("a", 1, 10);
    const inUse = cache.get("a")?.key;
    put("a", 2, 20);
    vi.advanceTimersByTime(10);
    expect(cache.get("a")?.key).toEqual(Buffer.from([2]));
    put("b", 3, 20);
    put("c", 4, 20);
    expect(cache.until("a")).toBe(0);
    expect(vi.getTimerCount()).toBe(2);
    cache.clear();
    expect(vi.getTimerCount()).toBe(0);
    expect(inUse).toEqual(Buffer.from([1]));
  });
});
