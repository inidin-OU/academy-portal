import { describe, expect, it } from "vitest";
import { legacyRounds, trendOf } from "@/components/kit-checks";

const at = "2026-11-04T09:00:00.000Z";
const note = (stage: string, text: string) => ({ at, stage, note: text });

describe("an older design's critique, read from its log (ADR 0226)", () => {
  it("gives each round's module verdicts, the whole and what the revision after it rewrote", () => {
    const { rounds, modules } = legacyRounds([
      note("structure", "3 modules, 7 blocks, 3 competencies, 3 milestones; 0 problem(s) by the rules"),
      note("critique", "module 1 of 2, m1-grundlagen: 44/100, 3 serious, 2 minor (openai gpt-6-astra)"),
      note("critique", "module 2 of 2, m2-dateien: 48/100, 2 serious, 3 minor (openai gpt-6-astra)"),
      note(
        "critique",
        "openai gpt-6-astra: 4 serious issue(s), 0 by the rules; the whole 46/100, weakest module m1-grundlagen 44/100",
      ),
      note("revise", "revision 1: 2 modules, 7 blocks; revised m1-grundlagen"),
      note("critique", "module 1 of 2, m1-grundlagen: 61/100, 1 serious, 2 minor (openai gpt-6-astra)"),
      note("critique", "openai gpt-6-astra: passed; the whole 72/100"),
    ]);
    expect(modules).toEqual(["m1-grundlagen", "m2-dateien"]);
    expect(rounds).toEqual([
      {
        modules: { "m1-grundlagen": { score: 44, high: 3, low: 2 }, "m2-dateien": { score: 48, high: 2, low: 3 } },
        whole: { score: 46, high: 4, passed: false },
        revised: "m1-grundlagen",
      },
      {
        modules: { "m1-grundlagen": { score: 61, high: 1, low: 2 } },
        whole: { score: 72, high: 0, passed: true },
        revised: null,
      },
    ]);
  });

  it("finds nothing in a log without a critique", () => {
    expect(legacyRounds([note("understand", "understood (mistral m); 0 open question(s)")]).rounds).toEqual([]);
  });

  it("calls a change of a few points about the same", () => {
    expect([trendOf(46, 47), trendOf(46, 50), trendOf(52, 78), trendOf(60, 50)]).toEqual([
      "same",
      "slightly",
      "better",
      "worse",
    ]);
  });
});
