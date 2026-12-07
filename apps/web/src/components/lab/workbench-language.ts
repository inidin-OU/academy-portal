// Which editor language (highlighting) a lab file gets, by its extension.
import type { EditorLanguage } from "../collab/text-editor";

const BY_EXTENSION: Record<string, EditorLanguage> = {
  py: "python",
  js: "javascript",
  mjs: "javascript",
  go: "go",
  java: "java",
  ps1: "powershell",
  psm1: "powershell",
  php: "php",
  cob: "cobol",
  cbl: "cobol",
  cpy: "cobol",
  sql: "sql",
  html: "html",
  htm: "html",
  css: "css",
  yaml: "yaml",
  yml: "yaml",
};

/** The editor language of a file, by its extension; Markdown when unknown. */
export const editorLanguageOf = (name: string): EditorLanguage =>
  BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""] ?? "markdown";
