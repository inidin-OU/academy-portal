// The name a code block's language is shown by above it (ADR 0592), without loading CodeMirror for it.

/** How a language is written for people, by the names written after ```. */
const NAMES: Record<string, string> = {
  python: "Python",
  py: "Python",
  javascript: "JavaScript",
  js: "JavaScript",
  mjs: "JavaScript",
  typescript: "TypeScript",
  ts: "TypeScript",
  jsx: "JSX",
  tsx: "TSX",
  json: "JSON",
  html: "HTML",
  xml: "XML",
  svg: "SVG",
  css: "CSS",
  sql: "SQL",
  yaml: "YAML",
  yml: "YAML",
  markdown: "Markdown",
  md: "Markdown",
  shell: "Shell",
  sh: "Shell",
  bash: "Bash",
  zsh: "Zsh",
  console: "Console",
  powershell: "PowerShell",
  ps1: "PowerShell",
  pwsh: "PowerShell",
  go: "Go",
  golang: "Go",
  java: "Java",
  php: "PHP",
  cobol: "COBOL",
  cob: "COBOL",
  cbl: "COBOL",
  c: "C",
  cpp: "C++",
  "c++": "C++",
  csharp: "C#",
  "c#": "C#",
  cs: "C#",
  kotlin: "Kotlin",
  kt: "Kotlin",
  rust: "Rust",
  rs: "Rust",
  ruby: "Ruby",
  rb: "Ruby",
  toml: "TOML",
  dockerfile: "Dockerfile",
  docker: "Dockerfile",
  diff: "Diff",
  patch: "Diff",
};

/** A code block's language as people write it, or the name as written (none: no language named). */
export function blockLanguageName(language: string | undefined): string | null {
  const key = (language ?? "").trim().toLowerCase();
  if (!key) return null;
  return NAMES[key] ?? (language ?? "").trim().slice(0, 24);
}
