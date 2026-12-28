/**
 * The handlers of failures ignored on purpose (logging/ignored.ts, ADR 0667): the fallback
 * goes back, one line per code and ten minutes says it, an error-level report is never throttled, and nothing throws.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  debugIgnored,
  failedWith,
  reportFailure,
  setIgnoredLog,
  Throttle,
  unreadBody,
  warnIgnored,
} from "../src/logging/ignored.js";

/** A logger that keeps its lines: level, fields and message. */
function keeping() {
  const lines: { level: string; obj: Record<string, unknown>; msg: string }[] = [];
  const at = (level: string) => (obj: object, msg: string) => lines.push({ level, obj: obj as never, msg });
  return { lines, log: { error: at("error"), warn: at("warn"), debug: at("debug") } };
}

afterEach(() => setIgnoredLog(null));

describe("ignored failures", () => {
  it("give back the fallback and say it once with a stable code", async () => {
    const { lines, log } = keeping();
    setIgnoredLog(log);
    const boom = new Error("boom");
    const first = await Promise.reject(boom).catch(warnIgnored("test.first", "the test ignores it", null));
    const again = await Promise.reject(boom).catch(warnIgnored("test.first", "the test ignores it", null));
    expect(first).toBeNull();
    expect(again).toBeNull();
    expect(lines).toEqual([
      { level: "warn", obj: { err: boom, code: "ignored.test.first" }, msg: "ignored: the test ignores it" },
    ]);
  });

  it("write expected failures at debug and unreadable bodies with their area's code", async () => {
    const { lines, log } = keeping();
    setIgnoredLog(log);
    expect(await Promise.reject(new Error("x")).catch(debugIgnored("test.expected", "it may fail"))).toBeUndefined();
    expect(await Promise.reject(new SyntaxError("not json")).catch(unreadBody("test.provider", {}))).toEqual({});
    expect(lines.map((l) => [l.level, l.obj.code])).toEqual([
      ["debug", "ignored.test.expected"],
      ["debug", "ignored.test.provider.body"],
    ]);
  });

  it("use the logger given, with its fields, and the API's for a level it lacks", async () => {
    const api = keeping();
    const own = keeping();
    setIgnoredLog(api.log);
    await Promise.reject(new Error("x")).catch(
      warnIgnored("test.own", "own logger", undefined, { log: own.log, fields: { job: "j1" } }),
    );
    await Promise.reject(new Error("y")).catch(
      failedWith("test.partial", "only error", undefined, { log: { warn: own.log.warn } }),
    );
    expect(own.lines.map((l) => [l.level, l.obj.code, l.obj.job])).toEqual([["warn", "ignored.test.own", "j1"]]);
    expect(api.lines.map((l) => [l.level, l.obj.code])).toEqual([["error", "failed.test.partial"]]);
  });

  it("report handled failures at error every time", async () => {
    const { lines, log } = keeping();
    setIgnoredLog(log);
    for (let i = 0; i < 3; i++) reportFailure("test.report", "it must be seen", new Error("x"));
    expect(await Promise.reject(new Error("y")).catch(failedWith("test.report", "it must be seen", false))).toBe(false);
    expect(lines.filter((l) => l.level === "error")).toHaveLength(4);
  });

  it("never throw, also when the logger does or none is set", async () => {
    setIgnoredLog({
      warn: () => {
        throw new Error("logger broke");
      },
    });
    expect(await Promise.reject(new Error("x")).catch(warnIgnored("test.throwing", "logger throws", 7))).toBe(7);
    setIgnoredLog(null);
    expect(await Promise.reject(new Error("x")).catch(warnIgnored("test.silent", "no logger", []))).toEqual([]);
    expect(() => reportFailure("test.silent", "no logger", new Error("x"))).not.toThrow();
  });

  it("refuse a key that can't be a code", () => {
    expect(() => warnIgnored("Not A Key", "why")).toThrow(/short dotted name/);
    expect(() => warnIgnored(`a.${"x".repeat(60)}`, "why")).toThrow(/short dotted name/);
  });
});

describe("the throttle", () => {
  it("lets a key speak once per period and counts the ones left out", () => {
    const t = new Throttle(1000);
    expect(t.take("k", 0)).toBe(0);
    expect(t.take("k", 10)).toBeNull();
    expect(t.take("k", 20)).toBeNull();
    expect(t.take("other", 30)).toBe(0);
    expect(t.take("k", 1000)).toBe(2);
    expect(t.take("k", 1500)).toBeNull();
  });
});
