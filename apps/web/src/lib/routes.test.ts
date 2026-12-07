import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { READ_SOURCES_TIMEOUT_MS, readSourceFiles } from "@/test/source-files";

interface Redirect {
  source: string;
  destination: string;
  permanent?: boolean;
  has?: { type: string; key: string; value?: string }[];
}
const app = (path: string) => new URL(`../app/${path}`, import.meta.url);

describe("route names (ADR 0249)", () => {
  it("are English, and the former German addresses redirect permanently", async () => {
    // next.config.mjs is plain JavaScript without types: loaded by its address.
    const config = (await import(/* @vite-ignore */ new URL("../../next.config.mjs", import.meta.url).href)) as {
      default: { redirects(): Promise<Redirect[]> };
    };
    const redirects = await config.default.redirects();
    const target = (source: string, query?: string) =>
      redirects.find(
        (r) => r.source === source && (query ? r.has?.some((h) => h.type === "query" && h.value === query) : !r.has),
      )?.destination;
    expect(target("/datenschutz")).toBe("/privacy");
    expect(target("/impressum")).toBe("/imprint");
    expect(target("/widerrufsbelehrung")).toBe("/withdrawal");
    expect(target("/kuendigen")).toBe("/cancel");
    expect(target("/kuendigen", "widerruf")).toBe("/cancel?type=withdrawal");
    // The query variant must come first, or the plain one would catch it.
    expect(redirects.findIndex((r) => r.has)).toBeLessThan(
      redirects.findIndex((r) => r.source === "/kuendigen" && !r.has),
    );
    expect(redirects.every((r) => r.permanent)).toBe(true);
    for (const page of ["privacy", "imprint", "withdrawal", "cancel"])
      expect(existsSync(app(`${page}/page.tsx`))).toBe(true);
    for (const old of ["datenschutz", "impressum", "widerrufsbelehrung", "kuendigen"])
      expect(existsSync(app(old))).toBe(false);
  });

  it(
    "are linked by their English names in the source, not through the redirects",
    async () => {
      const src = fileURLToPath(new URL("..", import.meta.url));
      const files = await readSourceFiles(src, (f) => /\.(tsx?|mjs)$/.test(f) && !f.endsWith(".test.ts"));
      const old = /["'`(\s}]\/(datenschutz|impressum|widerrufsbelehrung|kuendigen)\b/;
      expect(files.filter((f) => old.test(f.text)).map((f) => f.name)).toEqual([]);
    },
    READ_SOURCES_TIMEOUT_MS,
  );
});
