/**
 * Pinning tests for the mascot's slot catalogue (apps/api/src/mascot/slots.ts and, once it is split, its parts
 * src/mascot/mascot-slot-alts/emoji.ts, src/mascot/mascot-slot-alts/poses.ts and src/mascot/mascot-slot-alts/roles.ts):
 * the module's exports and constants, every slot key in the Mascot page's order, the whole catalogue as one fingerprint
 * (keys, groups, sizes, scales, PNG edges and every default alt text in its language order), a few slots in full, the
 * slot lookup, the speech variants and the file names. Written before the file is split, so the parts must give exactly
 * the same catalogue.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as slots from "../src/mascot/slots.js";
import {
  ALT_LANGUAGES,
  isSpeechVariant,
  SLOTS,
  slotFileNames,
  slotSpec,
  SPEECH_VARIANTS,
} from "../src/mascot/slots.js";

describe("the slot module's exports", () => {
  it("are the same names and constants", () => {
    expect(Object.keys(slots).sort()).toEqual([
      "ALT_LANGUAGES",
      "SLOTS",
      "SPEECH_SIZE",
      "SPEECH_VARIANTS",
      "STILL_SCALE",
      "fallbacks",
      "isSpeechVariant",
      "slotFileNames",
      "slotSpec",
    ]);
    expect(ALT_LANGUAGES).toEqual(["en", "de", "fr", "es", "it", "et"]);
    expect(slots.STILL_SCALE).toBe(0.9);
    expect(slots.SPEECH_SIZE).toBe(192);
    expect(SPEECH_VARIANTS).toEqual(["left-right", "nod", "tilt", "natural"]);
  });
});

describe("the catalogue", () => {
  it("has every slot key in the page's order", () => {
    expect(SLOTS.map((s) => s.key)).toEqual([
      "emoji.smile",
      "emoji.laugh",
      "emoji.wink",
      "emoji.excited",
      "emoji.thanks",
      "emoji.pondering",
      "emoji.aha",
      "emoji.amazed",
      "emoji.sceptical",
      "emoji.sad",
      "emoji.tired",
      "emoji.cheer",
      "emoji.listening",
      "emoji.oops",
      "emoji.neutral",
      "emoji.curious",
      "emoji.encouraging",
      "emoji.thumbs-up",
      "emoji.applause",
      "emoji.focused",
      "emoji.confused",
      "emoji.notice",
      "emoji.asleep",
      "emoji.angry",
      "emoji.scared",
      "emoji.embarrassed",
      "emoji.bored",
      "emoji.nervous",
      "emoji.proud",
      "emoji.relieved",
      "emoji.disgusted",
      "pose.hello",
      "pose.explaining",
      "pose.learning",
      "pose.thinking",
      "pose.idea",
      "pose.done",
      "pose.pointing-left",
      "pose.pointing-right",
      "pose.oops",
      "pose.listening",
      "pose.magnifier",
      "pose.notes",
      "pose.empty-box",
      "pose.sleeping",
      "pose.medal",
      "pose.compass",
      "pose.laptop",
      "pose.thumbs-up",
      "role.courses.portrait",
      "role.courses.pose",
      "role.plan.portrait",
      "role.plan.pose",
      "role.languages.portrait",
      "role.languages.pose",
      "role.knowledge.portrait",
      "role.knowledge.pose",
      "role.creative.portrait",
      "role.creative.pose",
      "role.slides.portrait",
      "role.slides.pose",
      "role.course-studio.portrait",
      "role.course-studio.pose",
      "role.lab.portrait",
      "role.lab.pose",
      "role.live.portrait",
      "role.live.pose",
      "role.help.portrait",
      "role.help.pose",
      "portrait",
      "symbol.colour",
      "symbol.white",
    ]);
    const groups: Record<string, number> = {};
    for (const s of SLOTS) groups[s.group] = (groups[s.group] ?? 0) + 1;
    expect(groups).toEqual({ emoji: 31, pose: 18, role: 20, portrait: 1, symbol: 2 });
  });

  it("is the same catalogue to the last alt text", () => {
    expect(createHash("sha256").update(JSON.stringify(SLOTS)).digest("hex")).toBe(
      "d47f707f57c9c7598fc6afbc2fadb8987efc772ecfa91ffb6f59cccb9b38cd93",
    );
  });

  it("gives every slot an alt text per language, in the language order, each with the name", () => {
    for (const s of SLOTS) {
      expect(Object.keys(s.alt)).toEqual([...ALT_LANGUAGES]);
      for (const text of Object.values(s.alt)) expect(text).toContain("{name}");
    }
  });

  it("keeps a still, a role and the brand slots as they are", () => {
    expect(slotSpec("emoji.smile")).toEqual({
      key: "emoji.smile",
      group: "emoji",
      sizes: [256],
      scale: 0.9,
      png: [],
      alt: {
        en: "{name} smiles.",
        de: "{name} lächelt.",
        fr: "{name} sourit.",
        es: "{name} sonríe.",
        it: "{name} sorride.",
        et: "{name} naeratab.",
      },
    });
    expect(slotSpec("pose.thumbs-up")).toEqual({
      key: "pose.thumbs-up",
      group: "pose",
      sizes: [256],
      scale: 0.9,
      png: [],
      alt: {
        en: "{name} gives a thumbs-up.",
        de: "{name} zeigt den Daumen hoch.",
        fr: "{name} lève le pouce.",
        es: "{name} levanta el pulgar.",
        it: "{name} alza il pollice.",
        et: "{name} näitab pöialt.",
      },
    });
    expect(slotSpec("role.help.pose")).toEqual({
      key: "role.help.pose",
      group: "role",
      sizes: [256],
      scale: 0.9,
      png: [],
      alt: {
        en: "{name} with a wrench",
        de: "{name} mit Schraubenschlüssel",
        fr: "{name} avec une clé",
        es: "{name} con una llave inglesa",
        it: "{name} con una chiave inglese",
        et: "{name} mutrivõtmega",
      },
    });
    expect(slotSpec("portrait")).toEqual({
      key: "portrait",
      group: "portrait",
      sizes: [64, 256],
      scale: 1,
      png: [96, 192],
      alt: {
        en: "{name}, the AI learning assistant",
        de: "{name}, der KI-Lernassistent",
        fr: "{name}, l’assistant d’apprentissage IA",
        es: "{name}, el asistente de aprendizaje con IA",
        it: "{name}, l’assistente di apprendimento IA",
        et: "{name}, tehisintellektil põhinev õpiabiline",
      },
    });
    expect(slotSpec("symbol.white")).toEqual({
      key: "symbol.white",
      group: "symbol",
      sizes: [64, 256],
      scale: 1,
      png: [],
      alt: {
        en: "{name}, the AI learning assistant",
        de: "{name}, der KI-Lernassistent",
        fr: "{name}, l’assistant d’apprentissage IA",
        es: "{name}, el asistente de aprendizaje con IA",
        it: "{name}, l’assistente di apprendimento IA",
        et: "{name}, tehisintellektil põhinev õpiabiline",
      },
    });
    expect(slotSpec("symbol.white")!.alt).toBe(slotSpec("portrait")!.alt);
    expect(slotSpec("symbol.colour")!.alt).toBe(slotSpec("portrait")!.alt);
  });
});

describe("the lookups", () => {
  it("find each slot as the catalogue holds it, and nothing else", () => {
    for (const s of SLOTS) expect(slotSpec(s.key)).toBe(s);
    expect(slotSpec("emoji.nope")).toBeUndefined();
    expect(slotSpec("")).toBeUndefined();
  });

  it("know the speech variants and nothing else", () => {
    for (const v of SPEECH_VARIANTS) expect(isSpeechVariant(v)).toBe(true);
    for (const v of ["x", "", "Nod", "nod "]) expect(isSpeechVariant(v)).toBe(false);
  });

  it("name the files of a slot", () => {
    expect(slotFileNames(slotSpec("portrait")!)).toEqual({
      files: { "64": "portrait.64.webp", "256": "portrait.256.webp" },
      png: { "96": "portrait.96.png", "192": "portrait.192.png" },
    });
    expect(slotFileNames(slotSpec("emoji.smile")!)).toEqual({ files: { "256": "emoji.smile.256.webp" }, png: {} });
    expect(slotFileNames(slotSpec("symbol.colour")!)).toEqual({
      files: { "64": "symbol.colour.64.webp", "256": "symbol.colour.256.webp" },
      png: {},
    });
  });
});
