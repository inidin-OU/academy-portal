import { describe, expect, it } from "vitest";
import { pickVoice } from "../src/ai/audio.js";
import {
  MarkStripper,
  markedLanguage,
  pieceLanguage,
  sentenceEnd,
  SentenceVoice,
  stripMarks,
} from "../src/modules/voice/sentences.js";

describe("an answer spoken sentence by sentence (ADR 0202, 0212)", () => {
  it("cuts the first piece at its first sentence, or at a comma once it is long enough", () => {
    const two = "Ein Service gibt Pods eine Adresse. Er verteilt die Anfragen auf alle Pods. ";
    expect(sentenceEnd(two, true)).toBe("Ein Service gibt Pods eine Adresse.".length);
    expect(sentenceEnd(two)).toBe(two.trimEnd().length);
    const long = "Wenn Sie einen Service anlegen und ihm einen Namen geben, bekommt er";
    expect(sentenceEnd(long, true)).toBe(long.indexOf(", ") + 1);
    expect(sentenceEnd(long)).toBe(-1);
  });

  it("tells the practice language from the person's own", () => {
    expect(pieceLanguage("¡Hola! ¿Qué desea tomar usted hoy?", ["es", "de"])).toBe("es");
    expect(pieceLanguage("Das heißt: Was möchten Sie trinken?", ["es", "de"])).toBe("de");
    expect(pieceLanguage("Très bien, c'est parfait.", ["fr", "de"])).toBe("fr");
    expect(pieceLanguage("Sehr gut, das war richtig.", ["fr", "de"])).toBe("de");
    // Nothing to tell by: the practice language.
    expect(pieceLanguage("Madrid.", ["es", "de"])).toBe("es");
  });

  it("says how far into the answer each piece reaches", async () => {
    const played: { seq: number; upTo: number; text: string }[] = [];
    const voice = new SentenceVoice({
      speak: async (text) => ({ audio: Buffer.from(text), contentType: "audio/mpeg" }),
      play: (seq, audio, upTo) => played.push({ seq, upTo, text: audio.audio.toString() }),
      goOn: async () => "yes",
      spoken: async () => {},
      off: () => {},
    });
    const answer = "Ein Service gibt einer Gruppe von Pods eine feste Adresse. Er verteilt die Anfragen. Fertig.";
    for (const delta of answer.match(/.{1,7}/gs)!) voice.push(delta);
    await voice.end();
    expect(played.map((p) => p.seq)).toEqual(played.map((_, i) => i));
    expect(played[0]).toMatchObject({
      upTo: "Ein Service gibt einer Gruppe von Pods eine feste Adresse.".length,
      text: "Ein Service gibt einer Gruppe von Pods eine feste Adresse.",
    });
    expect(played.at(-1)!.upTo).toBe(answer.length);
    expect(answer.slice(0, played.at(-1)!.upTo)).toBe(answer);
  });
});

describe("a voice for each language (ADR 0212)", () => {
  const catalog = [
    { id: "jana", name: "Jana", languages: ["de"], moods: ["neutral", "warm"] },
    { id: "claire", name: "Claire", languages: ["fr"], moods: ["neutral"] },
  ];
  it("reads the practice language with a voice of it, the person's own choice stays theirs", () => {
    // What the partner says in French: no choice of the person's, so a French voice instead of the provider's German one.
    expect(pickVoice("mistral", "jana", catalog, { language: "fr", purpose: "speech.companion" }).speaker).toBe(
      "claire",
    );
    // The person's own choice is kept, whatever it speaks.
    expect(
      pickVoice("mistral", null, catalog, { chosen: "jana", language: "de", purpose: "speech.companion" }).speaker,
    ).toBe("jana");
    // No voice of that language: the provider's stays.
    expect(pickVoice("mistral", "jana", catalog, { language: "it", purpose: "speech.companion" }).speaker).toBe("jana");
  });
});

describe("language marks in the partner's answers (ADR 0219)", () => {
  it("tells each piece's language by the marks and strips them", async () => {
    expect(stripMarks("Sag: ⟦fr⟧Bonjour, ça va ?⟦/fr⟧ Das heißt hallo.")).toBe(
      "Sag: Bonjour, ça va ? Das heißt hallo.",
    );
    expect(markedLanguage("⟦fr⟧Je voudrais un café, s'il vous plaît.⟦/fr⟧", null)).toEqual({
      language: "fr",
      open: null,
    });
    expect(markedLanguage("Das heißt: Ich hätte gern einen Kaffee.", null)).toEqual({ language: "", open: null });
    // A passage that goes on into the next piece.
    expect(markedLanguage("⟦fr⟧Bonjour, je m'appelle Paul.", null)).toEqual({ language: "fr", open: "fr" });
    expect(markedLanguage("Et vous ?⟦/fr⟧", "fr")).toEqual({ language: "fr", open: null });

    const strip = new MarkStripper();
    expect([strip.push("Sag ⟦f"), strip.push("r⟧Bonjour⟦/"), strip.push("fr⟧ danke."), strip.flush()].join("")).toBe(
      "Sag Bonjour danke.",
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
    });
    voice.push("⟦fr⟧Je voudrais un café, s'il vous plaît.⟦/fr⟧ Das heißt: Ich hätte gern einen Kaffee, bitte sehr.");
    await voice.end();
    expect(heard).toEqual([
      ["Je voudrais un café, s'il vous plaît.", "fr"],
      ["Das heißt: Ich hätte gern einen Kaffee, bitte sehr.", ""],
    ]);
  });

  it("reads a sentence that changes language in parts, each by a voice of its language", async () => {
    const heard: [string, string | null, number][] = [];
    const voice = new SentenceVoice({
      speak: async (text, marked) => (
        heard.push([text, marked, 0]),
        { audio: Buffer.from(text), contentType: "audio/mpeg" }
      ),
      play: (_seq, _audio, upTo) => (heard[heard.length - 1]![2] = upTo),
      goOn: async () => "yes",
      spoken: async () => {},
      off: () => {},
    });
    const answer = "Sag einfach ⟦fr⟧je voudrais un café⟦/fr⟧, das bedeutet ich hätte gern einen Kaffee.";
    voice.push(answer);
    await voice.end();
    // Never one voice for both languages; how far each part reaches counts the text as shown.
    const shown = stripMarks(answer);
    expect(heard).toEqual([
      ["Sag einfach", "", "Sag einfach ".length],
      ["je voudrais un café,", "fr", "Sag einfach je voudrais un café, ".length],
      ["das bedeutet ich hätte gern einen Kaffee.", "", shown.length],
    ]);
  });
});
