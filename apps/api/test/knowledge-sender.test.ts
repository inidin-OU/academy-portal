import { describe, expect, it } from "vitest";
import {
  checkSender,
  checkSenderBlocks,
  searchResultTexts,
  senderPlaceholder,
  type SenderContext,
} from "../src/knowledge/sender-check.js";
import { draftTemplate, renderDraft, rolePlaceholder, senderLines } from "../src/knowledge/draft.js";

/**
 * The sender of a text is the person's to name, checked by the server (ADR 0540; quality strategy
 * test classes ROLE-01 to ROLE-03). Development cases made up for these tests: other names,
 * organisations and languages than any demo, so the check can't be tuned to one data set.
 */

/** Passages of a made-up onboarding scenario: people of the documents, and a noun used with an article. */
const ONBOARDING = [
  "Szenario Wareneingang: Am ersten Tag begleitet Oskar Lindqvist die neue Kollegin. Die Schichtleitung prüft die Lieferscheine.",
  "Rückfragen zu Lieferung L-4471 beantwortet der Ansprechpartner im Lager, [Person 3].",
];
const SUPPORT_FR = ["Dans ce cas, Margaux Desrosiers rappelle le client sous 24 heures. La garantie couvre deux ans."];
const HELPDESK_ET = ["Juhtumi lahendab Kaarel Tamm. Seade vahetatakse välja kolme tööpäeva jooksul."];

const ctx = (material: string[], ownWords: string[], language: string): SenderContext => ({
  material,
  ownWords,
  language,
});

describe("ROLE-01: new names in the sources and no sender chosen", () => {
  it("a signature as a person of the documents becomes the placeholder, the signature's lines with it", () => {
    const text = [
      "Guten Tag Herr Ferreira,",
      "",
      "Ihre Lieferung L-4471 ist eingegangen.",
      "",
      "Viele Grüße",
      "Oskar Lindqvist",
      "Wareneingang",
      "",
      "Bitte ergänzen Sie den Absender.",
    ].join("\n");
    const out = checkSender(text, ctx(ONBOARDING, ["Schreib dem Kunden, dass L-4471 da ist."], "de"));
    expect(out.replaced).toEqual(["signature"]);
    expect(out.text).toBe(
      [
        "Guten Tag Herr Ferreira,",
        "",
        "Ihre Lieferung L-4471 ist eingegangen.",
        "",
        "Viele Grüße",
        "[Ihr Name]",
        "",
        "Bitte ergänzen Sie den Absender.",
      ].join("\n"),
    );
  });

  it("a self-introduction as a person of the documents becomes the placeholder, the rest of the sentence stays", () => {
    const out = checkSender(
      "Bonjour,\n\nje m'appelle Margaux Desrosiers du service client. La garantie couvre deux ans.",
      ctx(SUPPORT_FR, ["Rédige une réponse au client."], "fr"),
    );
    expect(out.replaced).toEqual(["introduction"]);
    expect(out.text).toBe("Bonjour,\n\nje m'appelle [Votre nom] du service client. La garantie couvre deux ans.");
  });

  it("a removed person ([Person n]) never signs, in any language", () => {
    const out = checkSender("Best regards,\n[Person 3]", ctx(ONBOARDING, ["Draft a reply."], "en"));
    expect(out.text).toBe("Best regards,\n[Your name]");
  });

  it("a name on the closing's own line, in Estonian", () => {
    const out = checkSender(
      "Tere!\n\nSeade vahetatakse välja.\n\nLugupidamisega, Kaarel Tamm",
      ctx(HELPDESK_ET, [], "et"),
    );
    expect(out.text).toBe("Tere!\n\nSeade vahetatakse välja.\n\nLugupidamisega, [Teie nimi]");
  });

  it("a role or a team as a signature, and a name that isn't in the material, stay", () => {
    for (const text of ["Mit freundlichen Grüßen\nIhr Wareneingang", "Kind regards,\nThe support team"]) {
      expect(checkSender(text, ctx(ONBOARDING, [], "de"))).toEqual({ text, replaced: [] });
    }
  });

  it("a noun the material uses with an article isn't taken for a name after a weak introduction", () => {
    const text = "Hallo,\nich bin Ansprechpartner für Ihre Lieferung.";
    expect(checkSender(text, ctx(ONBOARDING, [], "de"))).toEqual({ text, replaced: [] });
  });

  it("the placeholder is in the person's language, English where there is none of ours", () => {
    expect(["en", "de", "fr", "es", "it", "et", "pt", null].map(senderPlaceholder)).toEqual([
      "[Your name]",
      "[Ihr Name]",
      "[Votre nom]",
      "[Su nombre]",
      "[Il Suo nome]",
      "[Teie nimi]",
      "[Your name]",
      "[Your name]",
    ]);
  });
});

describe("ROLE-02: a sender the person chose, apart from the account and the documents' people", () => {
  it("a role the person named signs, also one that stands in the documents", () => {
    const text = "Saludos cordiales,\nOskar Lindqvist\nJefe de almacén";
    const own = ["Escribe la respuesta como Oskar Lindqvist, jefe de almacén."];
    expect(checkSender(text, ctx(ONBOARDING, own, "es"))).toEqual({ text, replaced: [] });
  });

  it("a practice role the person named is kept in the introduction and the signature", () => {
    const text = "Buongiorno,\nmi chiamo Giulia Moretti, responsabile qualità.\n\nCordiali saluti\nGiulia Moretti";
    const own = ["Esercizio: scrivi come Giulia Moretti, responsabile qualità."];
    expect(checkSender(text, ctx(ONBOARDING, own, "it"))).toEqual({ text, replaced: [] });
  });

  it("naming the sender's first name lets the model complete it, a recipient's surname doesn't", () => {
    const own = ["Unterschreibe als Oskar."];
    expect(checkSender("Viele Grüße\nOskar Lindqvist", ctx(ONBOARDING, own, "de")).replaced).toEqual([]);
    const recipient = ["Antworte Frau Lindqvist auf ihre Frage."];
    expect(checkSender("Viele Grüße\nOskar Lindqvist", ctx(ONBOARDING, recipient, "de")).replaced).toEqual([
      "signature",
    ]);
  });

  it("another person of the documents than the chosen one is still replaced", () => {
    const own = ["Write it as Oskar Lindqvist."];
    const out = checkSender("Hello,\nmy name is Margaux Desrosiers.\n\nRegards,\nOskar Lindqvist", {
      material: [...ONBOARDING, ...SUPPORT_FR],
      ownWords: own,
      language: "en",
    });
    expect(out.text).toBe("Hello,\nmy name is [Your name].\n\nRegards,\nOskar Lindqvist");
  });
});

describe("ROLE-03: only the sender changes; other people of the documents may be named", () => {
  it("a person of the documents named in the text, not as its writer, stays", () => {
    const text = [
      "Hallo,",
      "",
      "am ersten Tag begleitet Oskar Lindqvist Sie durch den Wareneingang; Rückfragen beantwortet [Person 3].",
      "",
      "Viele Grüße",
      "[Ihr Name]",
    ].join("\n");
    expect(checkSender(text, ctx(ONBOARDING, ["Willkommensmail schreiben"], "de"))).toEqual({ text, replaced: [] });
  });

  it("replacing the sender leaves every other character as it was", () => {
    const facts = "Die Lieferung L-4471 ist am 2026-11-30 eingegangen; die Garantie gilt 24 Monate, nicht 12.";
    const text = `Guten Tag,\n\n${facts}\n\nBeste Grüße\nOskar Lindqvist`;
    const out = checkSender(text, ctx(ONBOARDING, [], "de"));
    expect(out.text).toBe(`Guten Tag,\n\n${facts}\n\nBeste Grüße\n[Ihr Name]`);
    expect(out.text.split("\n").slice(0, 3)).toEqual(text.split("\n").slice(0, 3));
  });

  it("a text without a sender comes back unchanged", () => {
    const text = "Die Schichtleitung prüft die Lieferscheine. Oskar Lindqvist begleitet neue Kollegen.";
    expect(checkSender(text, ctx(ONBOARDING, [], "de"))).toEqual({ text, replaced: [] });
  });
});

describe("the answer's content blocks, checked like its text", () => {
  const who = ctx(ONBOARDING, [], "de");

  it("a signature spanning blocks is written into the first block it touches; citations stay", () => {
    const blocks = [
      { type: "text", text: "Ihre Lieferung ist da.", citations: [{ search_result_index: 0 }] },
      { type: "text", text: "\n\nViele Grüße\nOskar " },
      { type: "text", text: "Lindqvist" },
      { type: "text", text: "\nWareneingang" },
    ];
    const out = checkSenderBlocks(blocks, who) as { text?: string }[];
    expect(out.map((b) => b.text).join("")).toBe("Ihre Lieferung ist da.\n\nViele Grüße\n[Ihr Name]");
    expect(out[0]).toEqual(blocks[0]);
    expect(out.every((b) => b.text !== "")).toBe(true);
  });

  it("blocks other than text and blocks without a sender stay as they are", () => {
    const blocks = [
      { type: "thinking", text: undefined },
      { type: "text", text: "Oskar Lindqvist begleitet Sie am ersten Tag." },
    ];
    expect(checkSenderBlocks(blocks, who)).toBe(blocks);
  });

  it("the material of a conversation is the text of its search results", () => {
    const history = [
      {
        content: [
          { type: "search_result", source: "knowledge:1#1", title: "A", content: [{ type: "text", text: "eins" }] },
          { type: "text", text: "die Frage" },
        ],
      },
      { content: "eine Antwort" },
    ];
    expect(searchResultTexts(history)).toEqual(["eins"]);
  });
});

describe("drafts: the model's places, filled in by the server (ADR 0540)", () => {
  const who = ctx(ONBOARDING, ["Schreib dem Kunden zu L-4471."], "de");

  it("a name the model wrote where the sender introduces themself or signs becomes the sender's place", () => {
    const text = "Hallo,\n\nmein Name ist Paulina Wróbel. Die Lieferung ist da.\n\nViele Grüße\nPaulina Wróbel\nLager";
    expect(draftTemplate(text, who)).toBe(
      "Hallo,\n\nmein Name ist {{SENDER}}. Die Lieferung ist da.\n\nViele Grüße\n{{SIGNATURE}}",
    );
  });

  it("a person of the documents in the text stays, a name on the closing's line is split off, a missing signature is added", () => {
    expect(draftTemplate("Oskar Lindqvist zeigt Ihnen das Lager.\n\nBeste Grüße, Oskar Lindqvist", who)).toBe(
      "Oskar Lindqvist zeigt Ihnen das Lager.\n\nBeste Grüße,\n{{SIGNATURE}}",
    );
    expect(draftTemplate("Die Lieferung ist da.", who)).toBe("Die Lieferung ist da.\n\n{{SIGNATURE}}");
  });

  it("the sender's lines for each choice; an open role is never signed with", () => {
    expect(senderLines({ kind: "open" }, "Konto Name", "fr")).toEqual({
      name: "[Votre nom]",
      role: "[Votre fonction]",
      signature: "[Votre nom]",
    });
    expect(senderLines({ kind: "me" }, "Mira Kovač", "de").signature).toBe("Mira Kovač");
    expect(senderLines({ kind: "me" }, null, "de").name).toBe("[Ihr Name]");
    expect(senderLines({ kind: "named", name: "Team Logistik" }, null, "de")).toEqual({
      name: "Team Logistik",
      role: "[Ihre Funktion]",
      signature: "Team Logistik",
    });
    expect(senderLines({ kind: "practice", role: "Einkauf", name: "Aiko Tanaka" }, null, "en").signature).toBe(
      "Aiko Tanaka\nEinkauf",
    );
    expect(["en", "de", "fr", "es", "it", "et", "pt"].map(rolePlaceholder)).toEqual([
      "[Your role]",
      "[Ihre Funktion]",
      "[Votre fonction]",
      "[Su cargo]",
      "[Il Suo ruolo]",
      "[Teie amet]",
      "[Your role]",
    ]);
  });

  it("ROLE-03: two senders give the same text apart from the sender's places", () => {
    const template = "Mein Name ist {{SENDER}} ({{ROLE}}).\nDie Garantie gilt 24 Monate.\n\nViele Grüße\n{{SIGNATURE}}";
    const a = renderDraft(template, { kind: "named", name: "Jonas Berg", role: "Lager" }, null, "de");
    const b = renderDraft(template, { kind: "practice", role: "Schichtleitung" }, null, "de");
    expect(a).toBe("Mein Name ist Jonas Berg (Lager).\nDie Garantie gilt 24 Monate.\n\nViele Grüße\nJonas Berg\nLager");
    expect(b).toBe(
      "Mein Name ist [Ihr Name] (Schichtleitung).\nDie Garantie gilt 24 Monate.\n\nViele Grüße\n[Ihr Name]\nSchichtleitung",
    );
    expect(a.split("\n").slice(1, 4)).toEqual(b.split("\n").slice(1, 4));
  });
});
