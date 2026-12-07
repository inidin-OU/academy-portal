import { describe, expect, it } from "vitest";
import { restoreNames } from "../src/knowledge/live-names.js";

describe("names read live for a document searched only (ADR 0495)", () => {
  const original = [
    "# Ansprechpartner",
    "",
    "| Bereich  | Ansprechpartner | Telefon |",
    "|---|---|---|",
    "| IT       | Max Müller      | 0170 1234567 |",
    "| HR       | Erika Weber     | 0170 7654321 |",
    "",
    "Bei Störungen ruft Herr Max Müller an: max.mueller@example.com.",
  ].join("\n");

  it("takes each line with a placeholder from the original, a table's padding aside", () => {
    const passage = "| Bereich | Ansprechpartner | Telefon |\n|---|---|---|\n| HR | [Person 2] | [phone] |";
    expect(restoreNames(passage, original)).toBe(
      "| Bereich | Ansprechpartner | Telefon |\n|---|---|---|\n|HR|Erika Weber|0170 7654321|",
    );
    expect(restoreNames("Bei Störungen ruft Herr [Person 1] an: [email].", original)).toBe(
      "Bei Störungen ruft Herr Max Müller an: max.mueller@example.com.",
    );
  });

  it("keeps a line it can't find, and what was removed whole", () => {
    expect(restoreNames("Notiz: [Person 3] kommt später.", original)).toBe("Notiz: [Person 3] kommt später.");
    expect(restoreNames("[removed]", original)).toBe("[removed]");
  });
});
