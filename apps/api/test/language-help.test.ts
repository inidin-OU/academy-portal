import { describe, expect, it } from "vitest";
import { languageHelp } from "../src/companion/language-help.js";
import { markQuoted, SentenceVoice } from "../src/modules/voice/sentences.js";

describe("quick language questions (ADR 0219 addendum)", () => {
  it("tells a question about saying or understanding something from a wish for a course", () => {
    expect(languageHelp("Wie sagt man auf Französisch „Ich hätte gern einen Kaffee“?", "de")).toEqual({
      language: "fr",
    });
    expect(languageHelp("Was heißt merci beaucoup?", "de")).toEqual({ language: null });
    expect(languageHelp("How do you say 'good morning' in Spanish?", "en")).toEqual({ language: "es" });
    expect(languageHelp("Comment dit-on « bonjour » en allemand ?", "fr")).toEqual({ language: "de" });
    expect(languageHelp("Übersetze bitte: Wo ist der Bahnhof?", "de")).toEqual({ language: null });
    // Courses, trips and exams are for the course search; other questions aren't about a language.
    expect(languageHelp("Gibt es den Kurs auch auf Englisch?", "de")).toBeUndefined();
    expect(languageHelp("Ich will eine Reise nach Paris vorbereiten, wie sagt man dort hallo?", "de")).toBeUndefined();
    expect(languageHelp("Was ist ein Service in Kubernetes?", "de")).toBeUndefined();
    // Their own language named isn't a question about another.
    expect(languageHelp("Kannst du das auf Deutsch erklären?", "de")).toBeUndefined();
  });

  it("marks a quoted phrase in the practice language the partner left unmarked, and reads it apart", async () => {
    expect(markQuoted("Sag einfach „je voudrais un café“, wenn du bestellst.", "fr", "de")).toBe(
      "Sag einfach „⟦fr⟧je voudrais un café⟦/fr⟧“, wenn du bestellst.",
    );
    expect(markQuoted("Das Wort *bitte* ist höflich.", "fr", "de")).toBe("Das Wort *bitte* ist höflich.");
    expect(markQuoted("Schon markiert: ⟦fr⟧« merci »⟦/fr⟧ heißt danke.", "fr", "de")).toBe(
      "Schon markiert: ⟦fr⟧« merci »⟦/fr⟧ heißt danke.",
    );

    const heard: [string, string | null][] = [];
    const voice = new SentenceVoice({
      speak: async (text, marked) => (
        heard.push([text, marked]),
        { audio: Buffer.from(text), contentType: "audio/mpeg" }
      ),
      play: () => {},
      goOn: async () => "yes",
      spoken: async () => {},
      off: () => {},
      mark: (raw) => markQuoted(raw, "fr", "de"),
    });
    voice.push("Sag einfach „je voudrais un café“, wenn du bestellst. Das ist sehr höflich und gut.");
    await voice.end();
    // Unmarked by the partner: the German parts still go by their words (null), the quoted French apart.
    expect(heard).toEqual([
      ["Sag einfach „", null],
      ["je voudrais un café“,", "fr"],
      ["wenn du bestellst.", null],
      ["Das ist sehr höflich und gut.", null],
    ]);
  });
});
