import { describe, expect, it } from "vitest";
import { asHandled, processedAnyway } from "../src/knowledge/handling.js";

describe("a document's handling (ADR 0494)", () => {
  const aboutPeople = {
    people: "about_people" as const,
    peopleCertain: true,
    peopleUse: "structure" as const,
    sensitivity: "personal" as const,
  };

  it("reads a document about people as one that names them when it is processed anyway", () => {
    for (const handling of ["force", "search_only"] as const) {
      expect(processedAnyway(handling)).toBe(true);
      expect(asHandled(aboutPeople, handling)).toEqual({
        people: "mentions",
        peopleCertain: false,
        peopleUse: null,
        sensitivity: "internal",
      });
    }
  });

  it("leaves the analysis as it is otherwise", () => {
    for (const handling of ["auto", "skip"] as const) {
      expect(processedAnyway(handling)).toBe(false);
      expect(asHandled(aboutPeople, handling)).toBe(aboutPeople);
    }
    const mentions = {
      people: "mentions" as const,
      peopleCertain: true,
      peopleUse: null,
      sensitivity: "confidential" as const,
    };
    expect(asHandled(mentions, "force")).toBe(mentions);
  });
});
