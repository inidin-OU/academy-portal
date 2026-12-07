// The comment check (scripts/comment-check.mjs, ADR 0567): its oxlint rules on good and bad example files,
// the word heuristics behind them, and the ratchet that keeps comment-baseline.json from growing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { badExamples, goodExamples, lintExamples } from "./fixtures/quality-examples.js";
// @ts-expect-error a plain script without types
import { isCommentedCode, isFiller } from "../../../scripts/quality/comment-rules.mjs";
// @ts-expect-error a plain script without types
import { exemptExport } from "../../../scripts/quality/doc-rules.mjs";
// @ts-expect-error a plain script without types
import { isGerman, wordsBeyond } from "../../../scripts/quality/text.mjs";
// @ts-expect-error a plain script without types
import { branchBase, compare, lowered, parseDiff, runOxlint, tally } from "../../../scripts/quality/ratchet.mjs";

/** The repository's root, where oxlint and the checks' scripts are. */
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
/** oxlint from the repository, run on a folder of examples. */
const lint = (config: string, cwd: string) => runOxlint(repoRoot, config, cwd);

/** The comment rules as .oxlintrc.comment.json sets them, with the plugin at its absolute path. */
const commentConfig = {
  plugins: [],
  categories: { correctness: "off" },
  jsPlugins: [join(repoRoot, "scripts/quality/academy-plugin.mjs").replaceAll("\\", "/")],
  rules: JSON.parse(readFileSync(join(repoRoot, ".oxlintrc.comment.json"), "utf8").replace(/^\s*\/\/.*$/gm, "")).rules,
};

describe("the comment rules in oxlint", () => {
  const found = lintExamples(lint, [...goodExamples, ...badExamples], commentConfig);

  it.each(goodExamples.map((e) => [e.path, e]))("let %s through", (path) => {
    expect(found[path]).toEqual({});
  });

  it.each(badExamples.map((e) => [e.path, e]))("find what is wrong in %s", (path, e) => {
    expect(found[path]).toEqual(e.expect);
  });
});

describe("the heuristics", () => {
  it.each([
    [["const b = compute(a);"], true],
    [["if (b > 2) {", "  send(b);", "}"], true],
    [["<Button onClick={go}>", "</Button>"], true],
    [["await save(row);"], true],
    [["TODO: fix the rounding"], false],
    [["See https://example.com/a for the format."], false],
    [["Calls the server; it may fail."], false],
    [["The user, the organisation,"], false],
    [["oxlint-disable-next-line eslint/no-empty -- on purpose"], false],
  ])("%j is code: %s", (lines, code) => {
    expect(isCommentedCode(lines)).toBe(code);
  });

  it.each([
    [" reset the count", "resetCount();", true],
    [" return the result", "return result;", true],
    [" Learning", '["/home", { learn: "/help#home" }],', false],
    [" ── The board ──", "export function getBoardRoute(c) {", false],
    [" Live session", 'idField("Session ID", "sessionId", "liveSession"),', false],
    [" retry once: the relay drops the first call", "await send();", false],
  ])("%j above %j is filler: %s", (comment, next, filler) => {
    expect(isFiller(comment, next)).toBe(filler);
  });

  it("tells German comments from English ones that quote German", () => {
    expect(isGerman("Hier wird die Rechnung erstellt, wenn der Kurs nicht kostenlos ist.")).toBe(true);
    expect(isGerman('A negation ("nicht", "never"), a modal ("muss", "may") or a condition ("wenn").')).toBe(false);
    expect(isGerman("The Vertiefungen of a course and its Übersicht.")).toBe(false);
  });

  it("sees a doc comment that only repeats the name", () => {
    expect(wordsBeyond("Gets the user name.", ["getUserName"])).toEqual([]);
    expect(wordsBeyond("The name shown in the header.", ["userName"])).toEqual(["shown", "header"]);
  });

  it("exempts props types next to components and the exports Next.js reads", () => {
    expect(exemptExport("components/card.tsx", "CardProps")).toBe(true);
    expect(exemptExport("lib/card.ts", "CardProps")).toBe(false);
    expect(exemptExport("app/x/page.tsx", "default")).toBe(true);
    expect(exemptExport("app/x/route.ts", "GET")).toBe(true);
    expect(exemptExport("lib/route-helpers.ts", "GET")).toBe(false);
  });
});

describe("the ratchet", () => {
  const f = (file: string, rule: string, key: string | null, line = 1) => ({ file, rule, key, line });
  const baseline = { "a.ts": { "academy/export-doc": ["old"], "academy/file-header": 1 } };
  const untouched = () => false;

  it("lets the listed gaps through and fails new ones", () => {
    const now = [f("a.ts", "academy/export-doc", "old"), f("a.ts", "academy/file-header", null)];
    expect(compare(now, baseline, untouched).failing).toEqual([]);
    const more = [...now, f("a.ts", "academy/export-doc", "fresh"), f("b.ts", "academy/file-header", null)];
    expect(compare(more, baseline, untouched).failing.map((x: { why: string }) => x.why)).toEqual(["new", "new"]);
  });

  it("fails a listed gap whose lines the branch changed", () => {
    const now = [f("a.ts", "academy/export-doc", "old", 7)];
    const failing = compare(now, baseline, (x: { line: number }) => x.line === 7).failing;
    expect(failing).toEqual([expect.objectContaining({ key: "old", why: "changed" })]);
  });

  it("only ever lowers the baseline", () => {
    expect(compare([], baseline, untouched).lower).toBe(2);
    expect(lowered([f("a.ts", "academy/export-doc", "old"), f("c.ts", "academy/file-header", null)], baseline)).toEqual(
      {
        "a.ts": { "academy/export-doc": ["old"] },
      },
    );
    expect(tally([f("c.ts", "academy/file-header", null), f("c.ts", "academy/export-doc", "x")])).toEqual({
      "c.ts": { "academy/file-header": 1, "academy/export-doc": ["x"] },
    });
  });

  it("reads the changed lines from git diff -U0", () => {
    const diff = ["+++ b/a.ts", "@@ -3,0 +4,2 @@", "@@ -9 +11 @@", "@@ -20,3 +22,0 @@", "+++ /dev/null"].join("\n");
    expect(parseDiff(diff)).toEqual({
      "a.ts": [
        [4, 5],
        [11, 11],
      ],
    });
  });

  it("stops when a pull request's base is missing, rather than letting changed code through", () => {
    expect(() => branchBase(repoRoot, { CI_BASE_REF: "no-such-branch-for-the-test" })).toThrow(/not in this checkout/);
    expect(branchBase(repoRoot, { QUALITY_BASE: "HEAD" })).toMatch(/^[0-9a-f]{40}$/);
  });
});
