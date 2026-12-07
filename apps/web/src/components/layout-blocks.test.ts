import { describe, expect, it } from "vitest";
import { hashNames } from "@/components/fold";
import { SHORT_TEXT, splitFirstSentence } from "@/components/more-text";
import { matches } from "@/components/summary-list";
import { topOf, withSubTab } from "@/components/tabs";

describe("page building blocks", () => {
  it("reads the page's tab before a slash, so tabs of a tab don't lose the menu's place", () => {
    expect(topOf("#ai/providers")).toBe("ai");
    expect(topOf("#ai")).toBe("ai");
    expect(topOf("ai/providers/openai")).toBe("ai");
    expect(topOf("")).toBe("");
  });

  it("writes a chosen sub tab behind the page's tab, also on a page opened without one", () => {
    expect(withSubTab("#profile/page", "general")).toBe("profile/general");
    expect(withSubTab("#ai", "providers")).toBe("ai/providers");
    // The page's tab named by the caller counts before an address without one (#page, then #page/general before).
    expect(withSubTab("", "page", "profile")).toBe("profile/page");
    expect(withSubTab("#page", "general", "profile")).toBe("profile/general");
    // A sub tab named like its page's tab (#contracts → Details) keeps the page's tab.
    expect(withSubTab("#contracts", "details")).toBe("contracts/details");
    // HR alone opens /admin/teams on its only topic "rules": its part "teams" must not stand where the topic does.
    expect(withSubTab("", "teams", "rules")).toBe("rules/teams");
    // Nothing known: the sub tab alone, as before.
    expect(withSubTab("", "page")).toBe("page");
  });

  it("opens a folded part named after the page's tab, never by the tab's own name", () => {
    expect(hashNames("#payments/stripe", "stripe")).toBe(true);
    expect(hashNames("#ai/providers/openai", "openai")).toBe(true);
    expect(hashNames("#stripe", "stripe")).toBe(false);
    expect(hashNames("#payments/mollie", "stripe")).toBe(false);
  });

  it("keeps short intros whole and folds long ones after the first sentence", () => {
    expect(splitFirstSentence("Short and clear. Two sentences.")).toBeNull();
    const long = `Who works for the organisation and what they may do here. ${"Invite people by email, or bring a list in from a file; ".repeat(3)}Roles decide what each person sees.`;
    expect(long.length).toBeGreaterThan(SHORT_TEXT);
    expect(splitFirstSentence(long)).toEqual([
      "Who works for the organisation and what they may do here.",
      long.slice("Who works for the organisation and what they may do here. ".length),
    ]);
  });

  it("doesn't cut an intro at an abbreviation or before a lower-case word", () => {
    const text = `Connect e.g. an AI provider here, which then answers for every learner of the organisation. ${"More words follow here to make it long enough. ".repeat(3)}`;
    expect(splitFirstSentence(text)?.[0]).toBe(
      "Connect e.g. an AI provider here, which then answers for every learner of the organisation.",
    );
    expect(splitFirstSentence(`${"a".repeat(170)} no sentence end at all`)).toBeNull();
  });

  it("finds list entries by every word of the search, ignoring case and accents", () => {
    expect(matches("", "anything")).toBe(true);
    expect(matches("mia admin", "Mia Müller", "Administrator")).toBe(true);
    expect(matches("muller", "Mia Müller")).toBe(true);
    expect(matches("mia trainer", "Mia Müller", "Administrator")).toBe(false);
  });
});
