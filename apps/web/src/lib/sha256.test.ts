import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Sha256 } from "./sha256";

describe("SHA-256 in pieces (portal ADR 0475)", () => {
  it("gives node's hash for any length, fed in uneven pieces", () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100_003]) {
      const data = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 255);
      const h = new Sha256();
      for (let at = 0; at < n; at += 37) h.update(data.subarray(at, at + 37));
      expect(h.hex(), String(n)).toBe(createHash("sha256").update(data).digest("hex"));
    }
  });
});
