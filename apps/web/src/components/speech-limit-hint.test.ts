import { describe, expect, it } from "vitest";
import { speechLimited } from "./speech-limit-hint";

describe("languages only OpenAI or Azure read aloud (ADR 0238)", () => {
  it("marks Estonian and Lithuanian, not the languages Mistral reads", () => {
    expect(speechLimited("et")).toBe(true);
    expect(speechLimited("lt")).toBe(true);
    for (const code of ["en", "de", "fr", "es", "it", "bg", "sv"]) expect(speechLimited(code)).toBe(false);
    expect(speechLimited("xx")).toBe(false);
  });
});
