import { describe, expect, it } from "vitest";
import { INTERNAL_PAGES, isUnder } from "./learner-pages";

describe("pages kept from catalog learners", () => {
  it("lets a learner open their classes (ADR 0085)", () => {
    expect(isUnder("/my-classes", INTERNAL_PAGES)).toBe(false);
    expect(isUnder("/my-classes/6f1c2d8e-0000-4000-8000-000000000001", INTERNAL_PAGES)).toBe(false);
  });

  it("keeps the organisation's own groups, teams and people internal", () => {
    for (const path of ["/hubs", "/hubs/abc", "/my-team", "/reports", "/evidence", "/development", "/people/skills"])
      expect(isUnder(path, INTERNAL_PAGES)).toBe(true);
  });

  it("matches whole path segments only", () => {
    expect(isUnder("/hubsx", INTERNAL_PAGES)).toBe(false);
    expect(isUnder("/peoplex/1", INTERNAL_PAGES)).toBe(false);
  });
});
