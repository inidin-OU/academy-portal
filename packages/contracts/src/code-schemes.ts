// The colours of code blocks in a course's lessons (ADR 0592): a dark and a light scheme a design chooses between
// (`page.code`), each colour readable on its ground (4.5:1), so highlighted code never costs legibility.

/** The parts of a code block that have a colour. */
export const codeColours = [
  "bg",
  "fg",
  "line",
  "bar",
  "barFg",
  "select",
  "comment",
  "keyword",
  "string",
  "atom",
  "def",
  "type",
  "meta",
  "regexp",
  "invalid",
] as const;
/** One part of a code block that has a colour. */
export type CodeColour = (typeof codeColours)[number];

/** The two schemes: a dark ground (as code blocks had) and a light one. */
export const CODE_SCHEMES: Record<"dark" | "light", Record<CodeColour, string>> = {
  dark: {
    bg: "#0f172a",
    fg: "#e2e8f0",
    line: "#1e293b",
    bar: "#1e293b",
    barFg: "#cbd5e1",
    select: "#334155",
    comment: "#94a3b8",
    keyword: "#c4b5fd",
    string: "#86efac",
    atom: "#fdba74",
    def: "#93c5fd",
    type: "#5eead4",
    meta: "#cbd5e1",
    regexp: "#f9a8d4",
    invalid: "#fca5a5",
  },
  light: {
    bg: "#f8fafc",
    fg: "#1e293b",
    line: "#e2e8f0",
    bar: "#eef2f7",
    barFg: "#334155",
    select: "#dbe4f0",
    comment: "#475569",
    keyword: "#6d28d9",
    string: "#15803d",
    atom: "#c2410c",
    def: "#1d4ed8",
    type: "#0f766e",
    meta: "#475569",
    regexp: "#be185d",
    invalid: "#b91c1c",
  },
};

/** The colours a code scheme sets on the room, as `--course-code-*` variables (`barFg` → `--course-code-bar-fg`). */
export function codeLook(scheme: "dark" | "light"): Record<string, string> {
  return Object.fromEntries(
    codeColours.map((c) => [
      `--course-code-${c.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`,
      CODE_SCHEMES[scheme][c],
    ]),
  );
}
