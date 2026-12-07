// A block's rules without a database (ADR 0414, 0505): the writer's block and back, its parts, its units and a
// result per unit. Its own file to keep kits-factory-rules.test.ts small.
import { describe, expect, it } from "vitest";
import { KitBlockBody } from "@academy/contracts";
import { changedParts, clip, partOf, RepairBody, repaired, toBody, toWriter, WriterBody } from "../src/kits/factory.js";
import { compareUnits, derivedChecklist, joinSections, splitSections } from "../src/kits/units.js";
import { dueUnits, fingerprints, roundResults, unitContents, WHOLE } from "../src/kits/unit-review.js";

describe("the writer's block", () => {
  it("becomes the stored anatomy and back, with keys made usable", () => {
    const written = WriterBody.parse({
      objectives: ["Formulare sicher verarbeiten"],
      sections: [{ key: "intro", title: "", text: "Ein Formular schickt Felder per POST." }],
      examples: [
        {
          key: "Form Demo",
          title: "Formular",
          files: [{ name: "./index.php", content: "<?php echo 'ok';" }],
          http: [{ method: "POST", path: "/", form: [{ name: "title", value: "Suppe" }] }],
          expected: "ok",
        },
        { key: "Form Demo", title: "Noch eins", files: [{ name: "index.php", content: "<?php echo 1;" }] },
      ],
      exercises: [],
      mistakes: [],
      questions: [],
      flashcards: [],
      claims: [
        {
          key: "csrf",
          sentence: "Formulare brauchen ein CSRF-Token.",
          kind: "security",
          sourceUrl: "https://owasp.org/x",
        },
      ],
      sources: [],
    });
    const body = toBody(written);
    expect(body.examples.map((e) => e.key)).toEqual(["form-demo", "form-demo-2"]);
    expect(body.examples[0]).toMatchObject({
      files: { "index.php": "<?php echo 'ok';" },
      http: [{ method: "POST", path: "/", form: { title: "Suppe" } }],
    });
    expect(toBody(toWriter(body))).toEqual(body);
  });

  it("cuts titles written too long at a word and keeps an exercise without tests (a topic without code)", () => {
    const long = `${"Ein sehr langer Beispieltitel ".repeat(8)}Ende`;
    const written = WriterBody.parse({
      objectives: ["COBOL-Programme gliedern"],
      sections: [{ key: "intro", title: "", text: "Ein Programm hat vier Divisions." }],
      examples: [{ key: "lang", title: long, files: [] }],
      exercises: [
        { key: "aufgabe", title: long, task: "Gliedern Sie das Programm.", starter: [], solution: [], tests: [] },
      ],
      mistakes: [{ title: `${long}${long}`, symptom: "Fehler", fix: "Punkt setzen" }],
      questions: [],
      flashcards: [],
      claims: [],
      sources: [],
    });
    const body = toBody(written);
    for (const title of [body.examples[0]!.title, body.exercises[0]!.title]) {
      expect(title.length).toBeLessThanOrEqual(160);
      expect(title).toMatch(/[a-z]…$/);
      expect(long.startsWith(title.slice(0, -1))).toBe(true);
    }
    expect(body.mistakes[0]!.title.length).toBeLessThanOrEqual(200);
    expect(body.exercises[0]!.tests).toEqual([]);
    expect(clip("kurz", 160)).toBe("kurz");
  });

  it("takes back from a repair only the parts it changed, the rest as it was", () => {
    const before = WriterBody.parse({
      objectives: ["Dateien lesen"],
      sections: [{ key: "intro", title: "", text: "Lange Erklärung, die bleibt." }],
      examples: [{ key: "a", title: "Alt", files: [] }],
      exercises: [],
      mistakes: [{ title: "Punkt vergessen", symptom: "Fehler", fix: "Punkt" }],
      questions: [],
      flashcards: [],
      claims: [],
      sources: [],
    });
    // Only the examples changed; a provider that names every part sends null for the rest.
    const parts = {
      ...RepairBody.parse({ examples: [{ key: "a", title: "Neu", files: [] }] }),
      sections: null,
    } as never;
    const after = repaired(before, parts);
    expect(after.examples[0]!.title).toBe("Neu");
    expect(after.sections).toEqual(before.sections);
    expect(after.mistakes).toEqual(before.mistakes);
    expect(repaired(before, {})).toEqual(before);
  });

  it("cuts any text or list over its limit (a long task, too many flashcards) instead of throwing the block away", () => {
    const task = `${"Lesen Sie die Datei und geben Sie jede Zeile aus. ".repeat(120)}`;
    const body = toBody(
      WriterBody.parse({
        objectives: ["Dateien lesen", "x".repeat(400)],
        sections: [{ key: "intro", title: "", text: "Eine Datei wird zeilenweise gelesen." }],
        examples: [],
        exercises: [{ key: "lesen", title: "Lesen", task, starter: [], solution: [], tests: [] }],
        mistakes: [],
        questions: [],
        flashcards: Array.from({ length: 70 }, (_, i) => ({ front: `Begriff ${i}`, back: "Bedeutung" })),
        claims: [],
        sources: [],
      }),
    );
    expect(body.exercises[0]!.task.length).toBeLessThanOrEqual(4000);
    expect(body.exercises[0]!.task).toMatch(/…$/);
    expect(body.objectives[1]!.length).toBeLessThanOrEqual(300);
    expect(body.flashcards).toHaveLength(60);
    expect(clip("x".repeat(300), 160)).toBe(`${"x".repeat(159)}…`);
  });
});

describe("the parts of a block (ADR 0414, 0505)", () => {
  const body = WriterBody.parse({
    objectives: ["Programme aufrufen"],
    sections: [{ key: "intro", title: "", text: `${"Ein CALL ruft ein anderes Programm auf. ".repeat(60)}` }],
    examples: [{ key: "call", title: "Aufruf", files: [{ name: "main.cob", content: "CALL 'SUB'." }] }],
    exercises: [
      { key: "sub", title: "Unterprogramm", task: "Schreiben Sie SUB.", starter: [], solution: [], tests: [] },
    ],
    mistakes: [{ title: "GOBACK vergessen", symptom: "läuft weiter", fix: "GOBACK" }],
    questions: [],
    flashcards: [],
    claims: [{ key: "call", sentence: "CALL ruft auf.", kind: "api" }],
    sources: [],
  });

  it("knows the part a finding names, in English and the course's languages", () => {
    expect(partOf("example call")).toBe("examples");
    expect(partOf("exercise sub solution")).toBe("exercises");
    expect(partOf("Beispiel 2")).toBe("examples");
    expect(partOf("Erklärung, Abschnitt 3")).toBe("sections");
    expect(partOf("Häufige Fehler")).toBe("mistakes");
    expect(partOf("Frage 4")).toBe("questions");
    expect(partOf("claim call")).toBe("claims");
    expect(partOf("Lernziele")).toBe("objectives");
    expect(partOf("overall")).toBeNull();
  });

  it("knows the parts a repair gave back", () => {
    expect(changedParts({ examples: body.examples, sections: null } as never)).toEqual(["examples"]);
  });
});

describe("a block's units (ADR 0505)", () => {
  const explanation = [
    "Vorweg ein Satz.",
    "",
    "## Der Compiler",
    "",
    "cobc übersetzt.",
    "",
    "```bash",
    "## kein Abschnitt",
    "cobc -x hallo.cbl",
    "```",
    "",
    "## Die Erweiterung",
    "",
    "Sie färbt den Code.",
  ].join(String.fromCharCode(10));

  it("splits the explanation at its headings, never inside code, keeps the keys it knows, and joins it back", () => {
    const sections = splitSections(explanation, [
      { key: "compiler", title: "Der Compiler" },
      { key: "editor", title: "Die Erweiterung" },
    ]);
    expect(sections.map((s) => [s.key, s.title])).toEqual([
      ["s1", ""],
      ["compiler", "Der Compiler"],
      ["editor", "Die Erweiterung"],
    ]);
    expect(sections[1]!.text).toContain("## kein Abschnitt");
    expect(joinSections(sections)).toBe(explanation);
  });

  it("takes a check list from a block written without one, and finds what is missing", () => {
    const body = KitBlockBody.parse({ objectives: ["x"], explanation, exercises: [] });
    const list = derivedChecklist(body);
    expect(list.units.map((u) => `${u.kind}:${u.key}`)).toEqual(["section:s1", "section:s2", "section:s3"]);
    expect(compareUnits(body, list)).toMatchObject({ passed: true, findings: [], media: [] });
    const more = {
      ...list,
      units: [
        ...list.units,
        { ...list.units[0]!, key: "setup", kind: "exercise" as const, title: "Einrichten" },
        { ...list.units[0]!, key: "shot", kind: "media" as const, title: "Screenshot" },
      ],
    };
    const found = compareUnits(body, more);
    expect(found.passed).toBe(false);
    expect(found.findings).toEqual([
      { unit: "setup", text: expect.stringMatching(/^exercise setup: missing from the block/) },
    ]);
    expect(found.media).toEqual(["Screenshot"]);
  });
});

describe("a result per unit (ADR 0505 part 3)", () => {
  const body = KitBlockBody.parse({
    objectives: ["x"],
    explanation: ["## Dateien", "", "Eine Datei hat Zeilen."].join(String.fromCharCode(10)),
    examples: [{ key: "lesen", title: "Lesen", files: { "main.py": "print(1)" } }],
    exercises: [{ key: "zaehlen", title: "Zählen", task: "Zähle.", solution: { "main.py": "print(2)" } }],
  });
  const list = derivedChecklist(body);
  const uses = { ...list, units: list.units.map((u) => (u.key === "zaehlen" ? { ...u, dependsOn: ["lesen"] } : u)) };

  it("binds a result to the unit's text and the units it uses, and reviews only what changed or hasn't passed", () => {
    const before = fingerprints(uses, unitContents(body, uses));
    const changed = { ...body, examples: [{ ...body.examples[0]!, files: { "main.py": "print(3)" } }] };
    const after = fingerprints(uses, unitContents(changed, uses));
    // The example changed, and the exercise that uses it; the section and the whole stay.
    expect([...before.keys()].filter((k) => before.get(k) !== after.get(k))).toEqual(["lesen", "zaehlen"]);
    const passed = (key: string) => ({
      unitKey: key,
      status: "passed" as const,
      problem: "",
      reason: "",
      fix: "",
      criterion: "",
      fingerprint: before.get(key)!,
      round: 1,
    });
    const latest = new Map(["s1", "lesen", "zaehlen", WHOLE].map((k) => [k, passed(k)]));
    expect(dueUnits(uses, before, latest)).toEqual({ units: [], whole: false });
    expect(dueUnits(uses, after, latest).units.map((u) => u.key)).toEqual(["lesen", "zaehlen"]);
  });

  it("counts a unit the reviewer gave nothing for as unchecked, never as passed", () => {
    const rows = roundResults(["s1", "lesen"], {
      results: [
        { unit: "s1", status: "passed", problem: "", reason: "", fix: "", criterion: "" },
        { unit: "anders", status: "passed", problem: "", reason: "", fix: "", criterion: "" },
      ],
      notes: "",
    });
    expect(rows.map((r) => [r.unitKey, r.status])).toEqual([
      ["s1", "passed"],
      ["lesen", "unchecked"],
    ]);
  });
});
