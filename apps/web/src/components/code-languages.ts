// The programming languages CodeMirror knows here: the lab's code editor and the highlighted code blocks of lesson
// texts (ADR 0592) both take them from this list, so a language added once works in both.
import type { Extension } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { php } from "@codemirror/lang-php";
import { StreamLanguage } from "@codemirror/language";
import { go } from "@codemirror/legacy-modes/mode/go";
import { c, cpp, csharp, java, kotlin } from "@codemirror/legacy-modes/mode/clike";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { cobol } from "@codemirror/legacy-modes/mode/cobol";
import { css } from "@codemirror/legacy-modes/mode/css";
import { html } from "@codemirror/legacy-modes/mode/xml";
import { sqlite } from "@codemirror/legacy-modes/mode/sql";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { json } from "@codemirror/legacy-modes/mode/javascript";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import type { LabLanguage } from "@academy/contracts";

/** A language the lab's code editor offers. */
export type EditorLanguage = "markdown" | "html" | "css" | "sql" | "yaml" | LabLanguage;

// The legacy modes are typed against @codemirror/streamparser, the same shape as StreamLanguage expects.
const legacy = (parser: unknown) => StreamLanguage.define(parser as Parameters<typeof StreamLanguage.define>[0]);

/** The code editor's languages, each made when it is needed. */
export const editorLanguages: Record<EditorLanguage, () => Extension> = {
  markdown: () => markdown(),
  python: () => python(),
  javascript: () => javascript(),
  go: () => legacy(go),
  java: () => legacy(java),
  powershell: () => legacy(powerShell),
  cobol: () => legacy(cobol),
  // PHP within HTML, as a page mixes them.
  php: () => php(),
  sql: () => legacy(sqlite),
  html: () => legacy(html),
  css: () => legacy(css),
  // The workplace lab's scenarios (ADR 0549).
  yaml: () => legacy(yaml),
};

/** More languages a lesson text's code block may name, beyond the editor's. */
const blockLanguages: Record<string, () => Extension> = {
  ...editorLanguages,
  typescript: () => javascript({ typescript: true }),
  jsx: () => javascript({ jsx: true }),
  tsx: () => javascript({ jsx: true, typescript: true }),
  json: () => legacy(json),
  shell: () => legacy(shell),
  c: () => legacy(c),
  cpp: () => legacy(cpp),
  csharp: () => legacy(csharp),
  kotlin: () => legacy(kotlin),
  rust: () => legacy(rust),
  ruby: () => legacy(ruby),
  toml: () => legacy(toml),
  dockerfile: () => legacy(dockerFile),
  diff: () => legacy(diff),
};

/** The other names people write after ``` for the same language. */
const ALIASES: Record<string, string> = {
  py: "python",
  js: "javascript",
  mjs: "javascript",
  ts: "typescript",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  console: "shell",
  ps1: "powershell",
  pwsh: "powershell",
  yml: "yaml",
  md: "markdown",
  xml: "html",
  svg: "html",
  "c++": "cpp",
  "c#": "csharp",
  cs: "csharp",
  kt: "kotlin",
  rs: "rust",
  rb: "ruby",
  golang: "go",
  cob: "cobol",
  cbl: "cobol",
  docker: "dockerfile",
  patch: "diff",
};

/** A code block's language by the name after its ```, in any case; null when it isn't one we highlight. */
export function blockLanguage(name: string | undefined): { name: string; make: () => Extension } | null {
  const key = (name ?? "").trim().toLowerCase();
  const known = ALIASES[key] ?? key;
  const make = blockLanguages[known];
  return make ? { name: known, make } : null;
}
