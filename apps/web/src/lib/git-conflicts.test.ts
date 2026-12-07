import { describe, expect, it } from "vitest";
import { conflictBlocks, resolveBlock } from "./git-conflicts";

const merged =
  "<<<<<<< main\nTomatensuppe\n=======\nKürbissuppe\n>>>>>>> soup\nBrot\n<<<<<<< main\nKuchen\n=======\nTorte\n>>>>>>> soup\n";

describe("conflict markers", () => {
  it("finds each conflicting part with both sides", () => {
    expect(conflictBlocks(merged)).toEqual([
      { ours: "Tomatensuppe\n", theirs: "Kürbissuppe\n" },
      { ours: "Kuchen\n", theirs: "Torte\n" },
    ]);
    expect(conflictBlocks("Brot\n")).toEqual([]);
  });

  it("resolves one part at a time", () => {
    const first = resolveBlock(merged, 0, "both");
    expect(first.startsWith("Tomatensuppe\nKürbissuppe\nBrot\n<<<<<<< main")).toBe(true);
    expect(resolveBlock(first, 0, "theirs")).toBe("Tomatensuppe\nKürbissuppe\nBrot\nTorte\n");
  });

  it("reads the diff3 style with a base part too", () => {
    expect(conflictBlocks("<<<<<<< a\nx\n||||||| base\no\n=======\ny\n>>>>>>> b\n")).toEqual([
      { ours: "x\n", theirs: "y\n" },
    ]);
  });
});
