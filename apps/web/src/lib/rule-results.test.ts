import { describe, expect, it } from "vitest";
import { format, type Values } from "./i18n/format";
import en from "./i18n/messages/en";
import de from "./i18n/messages/de";
import { ruleResultText } from "./rule-results";

const maybeIn = (locale: string, texts: Record<string, string>) => (key: string, values?: Values) => {
  const text = key.startsWith("rules.results.") ? texts[key.slice("rules.results.".length)] : undefined;
  return text === undefined ? undefined : format(locale, text, values);
};

describe("a rule's results in the log", () => {
  const english = maybeIn("en", (en.rules as unknown as { results: Record<string, string> }).results);

  it("puts the engine's codes into words", () => {
    expect(ruleResultText(english, "added")).toBe("added");
    expect(ruleResultText(english, "already")).toBe("already the case");
    expect(ruleResultText(english, "sent:1")).toBe("sent to 1 person");
    expect(ruleResultText(english, "sent:3")).toBe("sent to 3 people");
  });

  it("in the interface language", () => {
    const german = maybeIn("de", (de.rules as unknown as { results: Record<string, string> }).results);
    for (const code of ["added", "assigned", "sent:2"]) {
      expect(ruleResultText(german, code)).not.toBe(code);
      expect(ruleResultText(german, code)).not.toBe(ruleResultText(english, code));
    }
  });

  it("leaves an unknown code as it came", () => {
    expect(ruleResultText(english, "something_new")).toBe("something_new");
    expect(ruleResultText(english, "sent:x")).toBe("sent:x");
  });
});
