import { describe, expect, it } from "vitest";
import { MENTOR_SYSTEM } from "../src/ai/prompts.js";
import { MEMORY_SYSTEM, MINOR_MEMORY, SUMMARY_SYSTEM } from "../src/companion/memory.js";
import type { Tx } from "../src/db/client.js";
import { tutorContext } from "../src/integrations/tutor.js";

/**
 * The companion and the mentor are a help for learning, not a companion to depend on (ADR 0290):
 * they say they are an AI, build no emotional closeness, and neither guess nor keep how a learner feels.
 */
describe("the companion's rules", () => {
  it("says it is an AI and builds no dependency", () => {
    // Said when asked, and as the first words of a spoken conversation (ADR 0321).
    expect(MENTOR_SYSTEM).toContain(
      "You are an AI: say so when asked, and as your first words when a conversation is spoken",
    );
    expect(MENTOR_SYSTEM).toContain("never claim to be a person, to have feelings");
    expect(MENTOR_SYSTEM).toContain("not a friend, partner or therapist");
    expect(MENTOR_SYSTEM).toContain("don't press the learner to keep talking or to come back");
    expect(MENTOR_SYSTEM).toContain("Don't guess or comment on how the learner feels");
  });

  it("keeps no feelings in its memory or its summaries", () => {
    expect(MEMORY_SYSTEM).toContain("Never note feelings, moods or emotional states");
    expect(SUMMARY_SYSTEM).toContain("feelings and moods");
    expect(MINOR_MEMORY).toContain("feelings");
  });

  it("the live tutor says it is an AI and recognises no emotions", async () => {
    // Only the course and no material: the tutor's instructions alone.
    const tx = (async (strings: TemplateStringsArray) =>
      strings.join("").includes("from courses") ? [{ title: "Safety", summary: "Basics" }] : []) as unknown as Tx;
    const ctx = (await tutorContext(tx, "00000000-0000-0000-0000-000000000000", "en"))!;
    expect(ctx.prompt).toContain("You are an AI tutor: you say so as you open the conversation and whenever asked");
    expect(ctx.opening_text).toMatch(/AI tutor, not a person|KI-Tutor, kein Mensch/);
    expect(ctx.prompt).toContain("never to how they sound or look");
  });
});
