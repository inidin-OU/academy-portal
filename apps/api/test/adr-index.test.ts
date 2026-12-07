import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript in the repository's scripts folder, without type declarations
import { adrDir, adrIndex, lastSlot } from "../../../scripts/adr-index.mjs";

describe("index of the architecture decision records", () => {
  it("lists every record as it is (regenerate with docs:adr-index)", () => {
    expect(readFileSync(adrDir + "README.md", "utf8").replace(/\r\n/g, "\n")).toBe(adrIndex());
  });

  it("keeps a line for at least 50 numbers ahead, growing once every hundred", () => {
    expect(lastSlot(197)).toBe(300);
    expect(lastSlot(250)).toBe(300);
    expect(lastSlot(251)).toBe(400);
    // Two free numbers at the far end, each on a line of its own (0299, 0399 and 0499 were the pair's lower one until they were taken).
    expect(adrIndex()).toMatch(/\n<!-- 0600 -->\n\n<!-- 0599 -->\n/);
  });
});
