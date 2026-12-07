import { describe, expect, it } from "vitest";
import { safeNext } from "./launch";

// After an LMS launch the page goes on only to a path of this portal.
describe("safeNext", () => {
  it("keeps the portal's own paths", () => {
    expect(safeNext("/courses/abc?x=1#y")).toBe("/courses/abc?x=1#y");
    expect(safeNext(null)).toBe("/home");
  });

  it("never leaves the portal, also not by a backslash a browser reads as a slash", () => {
    for (const next of [
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "https://evil.example",
      "evil",
      "/a\\b",
    ]) {
      expect(safeNext(next), next).toBe("/home");
    }
  });
});
