import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MESSAGES,
  byKey,
  catalogSource,
  englishHash,
  filesIn,
  isFolder,
  isSorted,
  leadingDirectives,
  lockGaps,
  partsOf,
  sameLayout,
  writeLock,
  writeOverrides,
} from "../scripts/i18n/catalog";

describe("the translation lock (ADR 0560)", () => {
  it("writes languages and keys in code-unit order, one entry per line", () => {
    const dir = mkdtempSync(join(tmpdir(), "i18n-lock-"));
    try {
      const path = join(dir, "lock.json");
      writeLock(path, { it: { "nav.b": "2", "Nav.a": "1", "nav.a": "3" }, de: { "x.y": "4" } });
      expect(readFileSync(path, "utf8")).toBe(
        '{\n  "de": {\n    "x.y": "4"\n  },\n  "it": {\n    "Nav.a": "1",\n    "nav.a": "3",\n    "nav.b": "2"\n  }\n}\n',
      );
      const overrides = join(dir, "de.json");
      writeOverrides(overrides, { "b.c": { text: "B", source: "1" }, "a.c": { text: "A", source: "2", why: "w" } });
      expect(Object.keys(JSON.parse(readFileSync(overrides, "utf8")))).toEqual(["a.c", "b.c"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("knows a sorted object from one that isn't", () => {
    expect(isSorted({ a: 1, b: 2, "b.c": 3 })).toBe(true);
    expect(isSorted({ b: 1, a: 2 })).toBe(false);
    expect(isSorted(byKey({ "nav.z": 1, "nav.a": 2, auth: 3 }))).toBe(true);
    expect(isSorted({})).toBe(true);
  });

  it("finds the texts a language has without an entry, with their English hash now", () => {
    const english = new Map([
      ["nav.home", "Home"],
      ["nav.new", "New"],
      ["nav.notYet", "Not yet"],
    ]);
    const own = new Map([
      ["nav.home", "Start"],
      ["nav.new", "Neu"],
    ]);
    // nav.home keeps its entry (also an old hash: the next run sends that text again), nav.notYet has no text.
    expect(lockGaps({ "nav.home": "0123456789abcdef" }, english, own)).toEqual({ "nav.new": englishHash("New") });
    expect(englishHash("New")).toMatch(/^[0-9a-f]{16}$/);
  });
});

const DIRECTIVE = "/* oxlint-disable unicorn/no-thenable -- `then` is a text key here, never awaited */\n";

describe("i18n catalog files", () => {
  it("keeps the English file's lint directives on top of a language's file", () => {
    const source = catalogSource(
      "de",
      "admin",
      { title: "Titel" },
      leadingDirectives(`${DIRECTIVE}export default {};\n`),
    );
    const lines = source.split("\n");
    expect(lines[0]).toBe(DIRECTIVE.trimEnd());
    expect(lines[1]).toMatch(/^\/\/ Made by `pnpm i18n:translate`/);
    expect(source).toContain('"title": "Titel"');
  });

  it("takes only directives, and only from the top", () => {
    expect(leadingDirectives("// a note\nexport default {};\n")).toBe("");
    expect(leadingDirectives(`export default {};\n${DIRECTIVE}`)).toBe("");
    expect(leadingDirectives(`${DIRECTIVE}${DIRECTIVE}export default {};\n`)).toBe(DIRECTIVE + DIRECTIVE);
    expect(leadingDirectives(DIRECTIVE.replace("\n", "\r\n") + "export default {};\r\n")).toBe(DIRECTIVE);
  });

  it("gives every language the directive the English admin catalog has", () => {
    const english = leadingDirectives(readFileSync(join(MESSAGES, "en", "admin", "plan.ts"), "utf8"));
    expect(english).not.toBe("");
    for (const locale of ["de", "fr", "es", "it", "et"])
      expect(
        readFileSync(join(MESSAGES, locale, "admin", "plan.ts"), "utf8")
          .replace(/\r\n/g, "\n")
          .startsWith(english),
      ).toBe(true);
  });

  it("writes a file without directives as before", () => {
    expect(catalogSource("fr", "author", { a: "b" })).toMatch(/^\/\/ Made by/);
  });

  it("points a part in a folder at its English part and the shared types", () => {
    const source = catalogSource("de", "admin/plan", { a: "b" });
    expect(source).toContain('import type en from "../../en/admin/plan";');
    expect(source).toContain('import type { Widen } from "../../../types";');
  });
});

describe("namespaces kept as folders of parts", () => {
  const folders = readdirSync(join(MESSAGES, "en"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  it("reads the English index's parts in their order", () => {
    expect(folders).toContain("admin");
    expect(isFolder("admin")).toBe(true);
    expect(isFolder("nav")).toBe(false);
    expect(partsOf("admin")[0]).toEqual({ name: "general", from: "general", spread: true });
    for (const folder of folders) expect(partsOf(folder).length).toBeGreaterThan(1);
  });

  it("gives every language the same parts as English, and no single file beside them", () => {
    for (const locale of ["de", "fr", "es", "it", "et"])
      for (const folder of folders) {
        expect(existsSync(join(MESSAGES, locale, `${folder}.ts`))).toBe(false);
        expect(filesIn(join(MESSAGES, locale, folder))).toEqual(filesIn(join(MESSAGES, "en", folder)));
        expect(sameLayout(locale, folder)).toBe(true);
      }
    expect(sameLayout("de", "nav")).toBe(true);
  });
});
