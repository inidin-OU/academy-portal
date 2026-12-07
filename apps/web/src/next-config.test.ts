import { describe, expect, it } from "vitest";
import nextConfig from "../next.config.mjs";

// A second `async redirects()` in the config object silently replaced the first, and the old
// Studio and Creative Space routes stopped redirecting. Every old route must stay listed.
describe("next.config redirects", () => {
  it("keeps the moved routes (ADR 0191) and the German legal routes (ADR 0249)", async () => {
    const redirects = await nextConfig.redirects!();
    const sources = redirects.map((r) => r.source);
    for (const source of [
      "/studio/presentations/:id",
      "/creative/kits",
      "/datenschutz",
      "/impressum",
      "/widerrufsbelehrung",
      "/kuendigen",
    ]) {
      expect(sources).toContain(source);
    }
    expect(redirects.find((r) => r.source === "/creative/kits")?.destination).toBe("/material-kits");
    expect(redirects.find((r) => r.source === "/datenschutz")?.destination).toBe("/privacy");
  });
});
