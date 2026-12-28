import { beforeEach, describe, expect, it } from "vitest";
import {
  agentOf,
  configureErrorReports,
  ignored,
  maskMessage,
  maskStack,
  pagePattern,
  reportClientError,
  resetErrorReports,
  type ClientErrorReport,
} from "./client-errors";

// The browsers' error reports (central logging, the portal's ADR 0669): masked, the page as its pattern, throttled.
// The portal holds this file; the console and the site keep byte-exact copies.

describe("masking", () => {
  it("takes out addresses, tokens, ids, long digit runs and queries from a message", () => {
    const m = maskMessage(
      "no user anna.b@example.org with id 3fa85f64-5717-4562-b3fc-2c963f66afa6, phone 0151234567, key " +
        "abc123def456ghi789jkl012 at /x?code=secret",
    );
    expect(m).toBe("no user [email] with id [id], phone #, key [token] at /x?[query]");
  });

  it("keeps a stack's places and lines but not a user folder or a bearer", () => {
    const s = maskStack("at f (file:///C:/Users/anna/app.js:1:2)\nBearer abcdefghijk");
    expect(s).toBe("at f (file:///C:/Users/[user]/app.js:1:2)\nBearer [redacted]");
  });
});

describe("the page", () => {
  it("names a route parameter's value by its name", () => {
    expect(pagePattern("/courses/intro-python/lessons/7", { courseId: "intro-python", lesson: "7" })).toBe(
      "/courses/[courseId]/lessons/[lesson]",
    );
    expect(pagePattern("/docs/a/b", { path: ["a", "b"] })).toBe("/docs/[path]/[path]");
  });

  it("masks what looks like an id without parameters, and drops query and fragment", () => {
    expect(pagePattern("/people/3fa85f64-5717-4562-b3fc-2c963f66afa6/edit?tab=1#x")).toBe("/people/[id]/edit");
    expect(pagePattern("/orders/12345")).toBe("/orders/[id]");
    expect(pagePattern("/u/anna%40example.org")).toBe("/u/[id]");
    expect(pagePattern("/")).toBe("/");
  });
});

describe("the browser", () => {
  it("is its family, major version and system", () => {
    const chrome =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36";
    expect(agentOf(chrome)).toBe("Chrome 131 (Android)");
    const firefox = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
    expect(agentOf(firefox)).toBe("Firefox 133 (Windows)");
    const safari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
    expect(agentOf(safari)).toBe("Safari 18 (iOS)");
    expect(agentOf("curl/8")).toBeNull();
  });
});

describe("reporting", () => {
  const sent: ClientErrorReport[] = [];
  beforeEach(() => {
    sent.length = 0;
    resetErrorReports();
    configureErrorReports((r) => void sent.push(r));
  });

  it("sends a kind once per page load and at most five a minute", async () => {
    const now = 1_000_000;
    expect(reportClientError(new TypeError("x is undefined"), "/a", now)).toBe(true);
    expect(reportClientError(new TypeError("x is undefined"), "/a", now)).toBe(false);
    for (let i = 0; i < 6; i++) reportClientError(new Error(`kind ${"x".repeat(i)}`), "/a", now);
    expect(reportClientError(new Error("later"), "/a", now + 61_000)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(sent.map((r) => r.message)).toEqual([
      "TypeError: x is undefined",
      "Error: kind ",
      "Error: kind x",
      "Error: kind xx",
      "Error: kind xxx",
      "Error: later",
    ]);
  });

  it("ignores the browser's own notices and extensions' errors", () => {
    expect(ignored("ResizeObserver loop completed with undelivered notifications.", null)).toBe(true);
    expect(ignored("Script error.", null)).toBe(true);
    expect(ignored("x", "Error\n    at f (chrome-extension://abc/content.js:1:2)")).toBe(true);
    expect(ignored("x", "Error\n    at f (https://portal.example/_next/a.js:1:2)")).toBe(false);
  });

  it("sends nothing without a sender and never throws for odd values", () => {
    configureErrorReports(null);
    expect(reportClientError(new Error("x"), "/a")).toBe(false);
    configureErrorReports(() => {
      throw new Error("the network");
    });
    expect(reportClientError(Symbol("odd"), "/a")).toBe(true);
    expect(reportClientError(null, "/b")).toBe(true);
  });
});
