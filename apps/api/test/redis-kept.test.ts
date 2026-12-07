import { describe, expect, it } from "vitest";
import { KEPT_REDIS_DATABASES, redisToEmpty } from "./workers.js";

/**
 * The Redis databases a test run empties before it starts (global-setup.ts): on a shared developer machine
 * never a kept one by accident (13 and 14 for the full test runs, 15 the default); a run that names one
 * itself means it, and is warned. CI's Redis is the job's own.
 */
const FALLBACK = "redis://localhost:6379/15";
const numbers = (urls: string[]) => urls.map((u) => new URL(u).pathname);

describe("the Redis databases a test run empties", () => {
  it("are the run's and its workers' when it names a free one", () => {
    expect(numbers(redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/4" }, 1, FALLBACK))).toEqual(["/4"]);
    expect(numbers(redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/1" }, 4, FALLBACK))).toEqual([
      "/1",
      "/2",
      "/3",
      "/4",
    ]);
  });

  it("refuse a run without TEST_REDIS_URL outside CI: the default is kept", () => {
    expect(() => redisToEmpty({}, 1, FALLBACK)).toThrow(/TEST_REDIS_URL/);
  });

  it("refuse a kept database the workers of a lower base would reach by counting on: that is an accident", () => {
    expect(() => redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/11" }, 4, FALLBACK)).toThrow(/13, 14/);
    expect(() => redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/12" }, 2, FALLBACK)).toThrow(/13/);
    expect(numbers(redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/9" }, 4, FALLBACK))).toEqual([
      "/9",
      "/10",
      "/11",
      "/12",
    ]);
  });

  it("let a full test run's workers count on within 13–15 from a base it named there, with a warning", () => {
    const lines: string[] = [];
    const urls = redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/13" }, 3, FALLBACK, (l) => lines.push(l));
    expect(numbers(urls)).toEqual(["/13", "/14", "/15"]);
    expect(lines.join("")).toContain("13, 14, 15");
  });

  it("refuse workers past database 15, also from a base in 13–15", () => {
    expect(() => redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/14" }, 3, FALLBACK)).toThrow(/up to 16/);
    expect(() => redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/12" }, 5, FALLBACK)).toThrow(/up to 16/);
  });

  it("let a run that names a kept database itself go ahead, with a warning: that is a full test run's choice", () => {
    for (const n of KEPT_REDIS_DATABASES) {
      const lines: string[] = [];
      const urls = redisToEmpty({ TEST_REDIS_URL: `redis://localhost:6379/${n}` }, 1, FALLBACK, (l) => lines.push(l));
      expect(numbers(urls)).toEqual([`/${n}`]);
      expect(lines.join("")).toContain(`database ${n}`);
    }
    const quiet: string[] = [];
    redisToEmpty({ TEST_REDIS_URL: "redis://localhost:6379/4" }, 2, FALLBACK, (l) => quiet.push(l));
    expect(quiet).toEqual([]);
  });

  it("leave CI's own Redis to CI, with its values as they are", () => {
    expect(numbers(redisToEmpty({ CI: "true", TEST_REDIS_URL: "redis://127.0.0.1:6379/15" }, 1, FALLBACK))).toEqual([
      "/15",
    ]);
    expect(numbers(redisToEmpty({ GITEA_ACTIONS: "true" }, 1, FALLBACK))).toEqual(["/15"]);
  });
});
