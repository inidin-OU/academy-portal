// No key twice in one mapping of a CI workflow (ADR 0531): parsers differ there, and one silently drops a block.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain ES module of the repository's scripts, without types
import { duplicateKeys } from "../../../scripts/workflow-keys.mjs";

const dir = new URL("../../../.github/workflows/", import.meta.url);

describe("the CI workflows", () => {
  it("write no key twice in the same mapping", () => {
    const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
    expect(files).toContain("ci.yml");
    for (const f of files) expect(duplicateKeys(readFileSync(new URL(f, dir), "utf8")), f).toEqual([]);
  });

  it("finds a second key in one mapping, not the same key in another mapping, a list item or a block scalar", () => {
    const text = [
      "on:", // 1
      "  workflow_dispatch:", // 2
      "    inputs:", // 3
      "      candidate:", // 4
      '        default: ""', // 5
      "    inputs:", // 6
      "      shuffle:", // 7
      '        default: ""', // 8
      "jobs:", // 9
      "  build:", // 10
      "    steps:", // 11
      "      - name: one", // 12
      "        run: |", // 13
      "          name: not a key", // 14
      "          name: still not", // 15
      "      - name: two", // 16
      "        env:", // 17
      "          name: a key of env", // 18
      "        if: true", // 19
      "  test:", // 20
      "    steps: []", // 21
      "  build:", // 22
    ].join("\n");
    expect(duplicateKeys(text)).toEqual([
      { line: 6, key: "inputs", first: 3 },
      { line: 22, key: "build", first: 10 },
    ]);
  });

  it("knows quoted keys and comments", () => {
    expect(duplicateKeys('a:\n  "b": 1\n  # b: 2\n  b: 3\n')).toEqual([{ line: 4, key: "b", first: 2 }]);
  });
});
