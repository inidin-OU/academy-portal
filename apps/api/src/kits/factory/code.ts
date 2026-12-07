/** Running a block's code, and the code the security check flags without a model. */
import { KitBlockBody, type KitTest, labEntryFile, type LabLanguage } from "@academy/contracts";
import { RUN_TIMEOUT_MS } from "./types.js";

// ── Running code ──

/** A project's files as a run: its entry as the program, the rest beside it. */
export function runOf(
  language: LabLanguage,
  project: Record<string, string>,
  run: { stdin?: string; http?: KitTest["http"] },
) {
  const entry = labEntryFile[language] in project ? labEntryFile[language] : Object.keys(project)[0]!;
  const { [entry]: code, ...rest } = project;
  return {
    language,
    code: code ?? "",
    entry,
    files: rest,
    stdin: run.stdin,
    http: run.http,
    timeoutMs: RUN_TIMEOUT_MS,
  };
}

// ── Code the security check flags without a model ──

const RULES: { problem: string; test: RegExp; unless?: RegExp }[] = [
  {
    problem: "SQL built from a variable instead of a prepared statement with parameters",
    test: /(?:query|exec)\s*\(\s*["'][^"']*\b(?:select|insert|update|delete)\b[^"']*\$\w+/i,
  },
  {
    problem: "SQL built by joining a variable into the string",
    test: /["']\s*\.\s*\$_(?:GET|POST|REQUEST|COOKIE)\b|\b(?:select|insert|update|delete)\b[^;\n]*["']\s*\.\s*\$\w+/i,
  },
  {
    problem: "Request input printed without escaping (XSS)",
    test: /\b(?:echo|print)\b[^;\n]*\$_(?:GET|POST|REQUEST|COOKIE)\b/i,
    unless: /htmlspecialchars|htmlentities/i,
  },
  { problem: "Password hashed with md5 or sha1 instead of password_hash", test: /\b(?:md5|sha1)\s*\(\s*\$\w*pass/i },
  { problem: "The removed mysql_* functions", test: /\bmysql_(?:query|connect|fetch_\w+)\s*\(/i },
  { problem: "eval of input", test: /\beval\s*\(\s*\$_(?:GET|POST|REQUEST|COOKIE)/i },
];

/** One file's lines that the rules flag, as "where: problem". */
function fileFindings(where: string, text: string): string[] {
  const found: string[] = [];
  for (const line of text.split("\n")) {
    for (const rule of RULES) {
      if (rule.test.test(line) && !(rule.unless && rule.unless.test(line))) found.push(`${where}: ${rule.problem}`);
    }
  }
  return found;
}

/** Lines of the block's code that the rules flag, as "file: problem". */
export function staticFindings(body: KitBlockBody): string[] {
  const projects = [
    ...body.examples.map((e) => ({ where: `example ${e.key}`, files: e.files })),
    ...body.exercises.map((e) => ({ where: `exercise ${e.key} (solution)`, files: e.solution })),
  ];
  const found: string[] = [];
  for (const p of projects) {
    for (const [name, text] of Object.entries(p.files)) found.push(...fileFindings(`${p.where}, ${name}`, text));
  }
  return [...new Set(found)];
}
