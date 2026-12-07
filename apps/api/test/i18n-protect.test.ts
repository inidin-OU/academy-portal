import { describe, expect, it } from "vitest";
import {
  diagramLabel,
  diagramParts,
  joinPlural,
  pluralOf,
  pluralSentences,
  protect,
  protectSentence,
  samples,
  shape,
  unprotect,
} from "../scripts/i18n/protect.js";

describe("what DeepL may touch (ADR 0240)", () => {
  it("keeps placeholders, marked parts, line breaks and fixed names, and escapes the rest", () => {
    const xml = protect("I accept the <terms>terms for Premium</terms> of {org} & Academy\n<b>x</b> < 3", [
      "Academy",
      "Premium",
    ]);
    expect(xml).toBe(
      'I accept the <terms>terms for <keep>Premium</keep></terms> of <ph n="org"/> &amp; <keep>Academy</keep><br/><b>x</b> &lt; 3',
    );
    expect(unprotect(xml)).toBe("I accept the <terms>terms for Premium</terms> of {org} & Academy\n<b>x</b> < 3");
  });

  it("does not take a lone angle bracket for a tag", () => {
    expect(protect("a <b> c")).toBe("a &lt;b&gt; c");
    expect(unprotect(protect("a <b> c"))).toBe("a <b> c");
  });

  it("knows a text's placeholders and parts", () => {
    expect(shape("Hi {name}, see <link>here</link> ({count, plural, one {# day} other {# days}})")).toEqual({
      placeholders: ["count", "name"],
      tags: ["link"],
    });
  });
});

describe("plurals per language", () => {
  it("finds one plural at the top level", () => {
    const p = pluralOf("You have {count, plural, =0 {no courses} one {# course} other {# courses}} left.");
    expect(p).not.toBeNull();
    expect(p).not.toBe("many");
    const plural = p as Exclude<typeof p, null | "many">;
    expect(plural.variable).toBe("count");
    expect([...plural.branches.keys()]).toEqual(["=0", "one", "other"]);
    expect(pluralOf("plain")).toBeNull();
    expect(pluralOf("{a, plural, one {x} other {y}} and {b, plural, one {x} other {y}}")).toBe("many");
  });

  it("sends a whole sentence per category of the target language", () => {
    expect([...samples("pl").keys()].sort()).toEqual(["few", "many", "one", "other"]);
    expect(samples("pl").get("other")).toBe(1.5);
    expect(samples("lv").get("zero")).toBe(10);
    const plural = pluralOf(
      "You have {count, plural, =0 {no courses} one {# course} other {# courses}} left.",
    ) as NonNullable<Exclude<ReturnType<typeof pluralOf>, "many">>;
    const sentences = pluralSentences(plural, "pl");
    expect(sentences.map((s) => s.branch)).toEqual(["=0", ...samples("pl").keys()]);
    const few = sentences.find((s) => s.branch === "few")!;
    expect(protectSentence(few.text)).toBe("You have <num>2</num> courses left.");
    expect(protectSentence(sentences[0]!.text)).toBe("You have no courses left.");
  });

  it("puts the translations back into one plural with # for the number", () => {
    expect(
      joinPlural("count", [
        { branch: "one", xml: "Masz <num>1</num> kurs." },
        { branch: "few", xml: "Masz <num>2</num> kursy." },
      ]),
    ).toBe("{count, plural, one {Masz # kurs.} few {Masz # kursy.}}");
  });
});

describe("diagrams (canvas templates)", () => {
  const labels = (text: string) => diagramParts(text)!.filter((_, i) => i % 2);
  const relabel = (text: string, f: (label: string) => string) =>
    diagramParts(text)!
      .map((p, i) => (i % 2 ? f(p) : p))
      .join("");

  it("sends only the labels of a flowchart and keeps its code", () => {
    const flow = "flowchart TD\n  A([Start]) --> B[Collect ideas]\n  D -->|revise| C\n  D --> E([Done])";
    expect(labels(flow)).toEqual(["Start", "Collect ideas", "revise", "Done"]);
    expect(relabel(flow, (l) => l.toUpperCase())).toBe(
      "flowchart TD\n  A([START]) --> B[COLLECT IDEAS]\n  D -->|REVISE| C\n  D --> E([DONE])",
    );
  });

  it("knows the labels of mind maps, timelines and sequence diagrams", () => {
    expect(labels("mindmap\n  root((Topic))\n    Audience\n      Needs")).toEqual(["Topic", "Audience", "Needs"]);
    expect(labels("timeline\n  title Project plan\n  Week 1 : Research : Mood board")).toEqual([
      "Project plan",
      "Week 1",
      "Research",
      "Mood board",
    ]);
    expect(labels("sequenceDiagram\n  actor P as Participant\n  P->>T: Share version\n  T-->>P: Feedback")).toEqual([
      "Participant",
      "Share version",
      "Feedback",
    ]);
    expect(relabel("mindmap\n  root((Topic))\n    Audience", () => "X")).toBe("mindmap\n  root((X))\n    X");
  });

  it("leaves other texts alone and makes a translated label safe", () => {
    expect(diagramParts("A flowchart shows steps.")).toBeNull();
    expect(diagramLabel("Retour (rapide) : oui")).toBe("Retour rapide oui");
  });
});
