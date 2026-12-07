import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { READ_SOURCES_TIMEOUT_MS, readSourceFiles } from "@/test/source-files";
import { COVERING_HANDBOOKS, isLabel, normalise, unexplained } from "./coverage";
import { CONTENT_DIR, HANDBOOK_LOCALE } from "./load";

/**
 * Every button, field, tab and menu entry of the app is explained in the help (ADR 0489): a label the
 * learners', trainers' or administrators' handbook never names is a function nobody can look up.
 * The labels that weren't explained when this check began are listed in coverage-baseline.json, which
 * may only shrink: explain a label and its entry goes. Only a person lets a new one through, by adding
 * it there in the PR.
 */

const BASELINE_FILE = join(process.cwd(), "src/help/coverage-baseline.json");

let help: string;
beforeAll(async () => {
  const pages = await Promise.all(
    COVERING_HANDBOOKS.map((id) => readSourceFiles(join(CONTENT_DIR, HANDBOOK_LOCALE, id), (f) => f.endsWith(".md"))),
  );
  help = normalise(
    pages
      .flat()
      .map((p) => p.text)
      .join("\n"),
  );
}, READ_SOURCES_TIMEOUT_MS);

const readBaseline = (): Record<string, string> => JSON.parse(readFileSync(BASELINE_FILE, "utf8"));

describe("the help explains every function (ADR 0489)", () => {
  it("takes short texts as labels, and leaves out sentences, placeholders and progress", () => {
    expect(isLabel("knowledge.connectors.add", "Add connector")).toBe(true);
    expect(isLabel("knowledge.browse.open", "Browse…")).toBe(true);
    expect(isLabel("knowledge.uploads.rights", "What is the material?")).toBe(true);
    expect(isLabel("knowledge.common.saving", "Saving…")).toBe(false);
    expect(isLabel("knowledge.connectors.tokenOnce", "Shown only now.")).toBe(false);
    expect(isLabel("knowledge.connectors.lastSeen", "Last seen {time}")).toBe(false);
    expect(isLabel("errors.network", "No connection")).toBe(false);
    expect(isLabel("mascot.emoji.happy", "Happy face")).toBe(false);
    expect(isLabel("admin.people.namePlaceholder", "Alex Smith")).toBe(false);
    expect(isLabel("admin.import.exampleName2", "Sam Taylor")).toBe(false);
    expect(normalise("Send an invitation e-mail")).toBe(normalise("Send an invitation email"));
    expect(normalise("Browse…")).toBe("browse");
    expect(normalise("“Members of:”")).toBe('"members of:"');
    expect(normalise("Members  of:")).toBe("members of");
  });

  it("names every label in a handbook, but those listed when the check began (coverage-baseline.json)", () => {
    const baseline = readBaseline();
    const missing = unexplained(help).filter(([key]) => !(key in baseline));
    expect(
      missing.map(([key, text]) => `${key}: “${text}”`),
      "Explain these in the learners', trainers' or administrators' handbook (apps/docs/src/content/docs/en/…): " +
        "what the button or field does, where it is, what to choose. Only a person lets one through, in " +
        "apps/web/src/help/coverage-baseline.json.",
    ).toEqual([]);
  });

  it("lists in the baseline only labels still unexplained (UPDATE_HELP_COVERAGE=1 takes the others out)", () => {
    const baseline = readBaseline();
    const still = new Set(unexplained(help).map(([key]) => key));
    const done = Object.keys(baseline).filter((key) => !still.has(key));
    if (process.env.UPDATE_HELP_COVERAGE) {
      const kept = Object.fromEntries(Object.entries(baseline).filter(([key]) => still.has(key)));
      writeFileSync(BASELINE_FILE, `${JSON.stringify(kept, null, 2)}\n`);
      return;
    }
    expect(done, "explained now, or gone: run UPDATE_HELP_COVERAGE=1 to take them out of the baseline").toEqual([]);
  });
});
