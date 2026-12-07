/** Checks what the public CSP endpoint accepts, rejects and records for the operator. */
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const endpoint = "https://portal.example/csp-report";
const report = JSON.stringify({
  "csp-report": {
    "effective-directive": "img-src",
    "blocked-uri": "https://media.example/picture?size=small",
    "document-uri": "https://portal.example/course#outline",
  },
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("accepts a legacy report at the character limit and logs only the URL paths and origins", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const request = new Request(endpoint, { method: "POST", body: report.padEnd(8192) });
  expect((await POST(request)).status).toBe(204);
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    "csp-report img-src blocked=https://media.example/picture page=https://portal.example/course",
  );
});

it("accepts a Reporting API batch and keeps each logged directive on one line", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const body = JSON.stringify([{ body: { effectiveDirective: "img-src\nreport", blockedURL: "inline" } }]);
  expect((await POST(new Request(endpoint, { method: "POST", body }))).status).toBe(204);
  expect(warn).toHaveBeenCalledExactlyOnceWith("csp-report img-src?report blocked=inline page=");
});

it("rejects a body one character over the limit without a declared length", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const request = new Request(endpoint, { method: "POST", body: report.padEnd(8193) });
  expect(request.headers.has("content-length")).toBe(false);
  expect((await POST(request)).status).toBe(413);
  expect(warn).not.toHaveBeenCalled();
});

it("keeps the existing character allowance for multibyte report fields", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const body = JSON.stringify({ "csp-report": { "effective-directive": "img-src", note: "界".repeat(8000) } });
  expect((await POST(new Request(endpoint, { method: "POST", body }))).status).toBe(204);
  expect(warn).toHaveBeenCalledExactlyOnceWith("csp-report img-src blocked= page=");
});
