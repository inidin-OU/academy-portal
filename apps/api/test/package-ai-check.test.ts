import { describe, expect, it } from "vitest";
import { packageHoldsAiMedia } from "../src/media/uploads.js";

/**
 * A learning package's media and its AI label (ADR 0320): a package that couldn't be read through
 * is "not fully checked", never "no AI".
 */
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const off = {
  contentCredentials: { cert: null, key: null, alg: "es256" as const, tsaUrl: null, socket: null, stored: null },
};

describe("AI-made media in a learning package", () => {
  it("says it read every file of a small package", async () => {
    expect(
      await packageHoldsAiMedia(off, [
        { name: "a.png", data: png },
        { name: "index.html", data: Buffer.from("<p>") },
      ]),
    ).toEqual({ ai: false, complete: true });
  });

  it("says a package with more files than it reads was not fully checked, and logs it", async () => {
    const warned: string[] = [];
    const files = Array.from({ length: 2001 }, (_, i) => ({ name: `media/${i}.png`, data: png }));
    const check = await packageHoldsAiMedia(off, files, { warn: (_o, msg) => warned.push(msg ?? "") });
    expect(check).toEqual({ ai: false, complete: false });
    expect(warned.some((m) => m.includes("not fully checked"))).toBe(true);
  }, 120_000);
});
