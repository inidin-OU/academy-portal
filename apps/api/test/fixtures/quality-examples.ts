// Good and bad examples for the code-quality checks (scripts/comment-check.mjs and cycle-check.mjs, ADR 0567).
// test/comment-check.test.ts and test/cycle-check.test.ts write each file into a temporary folder and let
// oxlint check it there; `expect` names, per rule, how many findings the file must give.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** One example file: where it goes, what it holds, and the findings oxlint must report for it. */
export interface QualityExample {
  path: string;
  source: string;
  expect: Record<string, number>;
}

/** Files the comment rules must let through. */
export const goodExamples: QualityExample[] = [
  {
    path: "invoices.ts",
    expect: {},
    source: `// The invoice helpers: how an organisation's invoices are numbered and totalled.
import { readFileSync } from "node:fs";

/** The next free invoice number after the highest one in use, as the invoicing law wants them gapless. */
export function nextNumber(used: number[]): number {
  return Math.max(0, ...used) + 1;
}

/**
 * The total of an invoice in cents. Rounding happens per line, as on the printed invoice.
 * @param lines the amounts per line
 */
export const total = (lines: number[]) => lines.reduce((a, b) => a + Math.round(b), 0);

/** Where the template lives; the server reads it once at start-up. */
const template = "invoice.html";
export { template };
export { readFileSync };
export * from "node:path";

// An overloaded function carries its comment once, above the first signature.
/** Formats an invoice number for print or for the file name of its PDF. */
export function label(n: number): string;
export function label(n: number, file: true): string;
export function label(n: number, file?: boolean): string {
  // Why: the tax office reads the year in front of the number.
  return file ? \`invoice-\${n}\` : \`2026-\${n}\`;
}

export default readFileSync;
`,
  },
  {
    path: "app/courses/page.tsx",
    expect: {},
    source: `"use client";
// The course list page: every course the signed-in person may open, newest first.
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

export interface CoursesPageProps {
  children: ReactNode;
}

export default function CoursesPage({ children }: CoursesPageProps) {
  return <main>{children}</main>;
}
`,
  },
  {
    path: "prose.ts",
    expect: {},
    source: `// Comments that are prose, not code: the checks must leave them alone.
// TODO: fix the rounding once the tax office answers.
// See https://example.com/invoices for the format.
// Calls the server; it may fail, and then we retry once.
// "Kursfabrik Prozess Ist und Soll" is the report this follows.
// oxlint-disable-next-line eslint/no-empty -- the catch is empty on purpose.
try {
  JSON.parse("{}");
} catch {}
`,
  },
];

/** Files the comment rules must find fault with, with the number of findings per rule. */
export const badExamples: QualityExample[] = [
  {
    path: "no-header.ts",
    expect: { "academy/file-header": 1, "academy/export-doc": 1 },
    source: `export function add(a: number, b: number) {
  return a + b;
}
`,
  },
  {
    path: "glued-header.ts",
    expect: { "academy/file-header": 1 },
    source: `/** Adds two numbers, the way the price table needs them. */
export function add(a: number, b: number) {
  return a + b;
}
`,
  },
  {
    path: "thin-docs.ts",
    expect: { "academy/export-doc": 4 },
    source: `// Examples of doc comments that say nothing beyond the name.

/** The user name. */
export const userName = "x";

/** Total. */
export type Total = number;

export interface Missing {
  id: string;
}

// A line comment is not a doc comment.
export enum Kind {
  A,
}
`,
  },
  {
    path: "commented-code.ts",
    expect: { "academy/no-commented-code": 2 },
    source: `// Code that someone commented out instead of deleting it.
const a = 1;
// const b = compute(a);
// if (b > 2) {
//   send(b);
// }
/* console.log(a); */
export {};
`,
  },
  {
    path: "filler.ts",
    expect: { "academy/no-filler-comment": 1 },
    source: `// A comment that only says again what the next line does.
/** How many times the example ran; the reset below sets it back. */
let count = 1;
const resetCount = () => (count = 0);
// reset the count
resetCount();
export { count };
`,
  },
  {
    path: "german.ts",
    expect: { "academy/english-comment": 1 },
    source: `// Hier wird die Rechnung erstellt, wenn der Kurs nicht kostenlos ist.
export {};
`,
  },
];

/** Two modules that import each other: one circle, found once from each side. */
export const cycleExamples: QualityExample[] = [
  {
    path: "a.ts",
    expect: { "import/no-cycle": 1 },
    source: `// Module a, which reads b.\nimport { b } from "./b.js";\n/** The value of a, made from b's. */\nexport const a = () => b() + 1;\n`,
  },
  {
    path: "b.ts",
    expect: { "import/no-cycle": 1 },
    source: `// Module b, which reads a.\nimport { a } from "./a.js";\n/** The value of b, made from a's. */\nexport const b = (): number => (Math.random() > 2 ? a() : 0);\n`,
  },
  {
    path: "c.ts",
    expect: {},
    source: `// Module c, which needs only a type from d: that is no circle.\nimport type { D } from "./d.js";\n/** A D of nothing. */\nexport const empty: D[] = [];\n`,
  },
  {
    path: "d.ts",
    expect: {},
    source: `// Module d, which reads c.\nimport { empty } from "./c.js";\n/** The type of an entry of c's list. */\nexport type D = string;\n/** How many entries c starts with. */\nexport const count = empty.length;\n`,
  },
];

/** Runs oxlint with a configuration file on a folder, as scripts/quality/ratchet.mjs's runOxlint does. */
export type Lint = (config: string, cwd: string) => { file: string; rule: string }[];

/**
 * Writes the examples into a new temporary folder with an oxlint configuration made of `config`, lets
 * oxlint check them as the checks do, and returns how many findings each file gave per rule. The test
 * passes oxlint in: a helper that reached outside apps/api itself would tie every test to the scripts.
 */
export function lintExamples(
  lint: Lint,
  examples: QualityExample[],
  config: object,
): Record<string, Record<string, number>> {
  const dir = mkdtempSync(join(tmpdir(), "academy-quality-"));
  try {
    for (const e of examples) {
      mkdirSync(dirname(join(dir, e.path)), { recursive: true });
      writeFileSync(join(dir, e.path), e.source);
    }
    writeFileSync(join(dir, "oxlintrc.json"), JSON.stringify(config));
    const found: Record<string, Record<string, number>> = Object.fromEntries(examples.map((e) => [e.path, {}]));
    for (const d of lint(join(dir, "oxlintrc.json"), dir)) {
      const rules = (found[d.file] ??= {});
      rules[d.rule] = (rules[d.rule] ?? 0) + 1;
    }
    return found;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
