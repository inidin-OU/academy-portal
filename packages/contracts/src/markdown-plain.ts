// Lesson texts as plain words, for search, the AI and read aloud (ADR 0556).
/**
 * A lesson text's words without its Markdown signs (ADR 0556): for the search index and the AI's
 * passages, word counts and anything else that reads the text rather than shows it. Paragraphs stay
 * apart (an empty line), headings, list items, quotes and table rows become lines of their own; code
 * keeps its text, links and pictures their words, HTML tags, the mascot's codes and callout markers go.
 */
export function markdownToPlain(markdown: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  let table = false;
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((line, i) => {
    const opens = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (opens && opens[1]!.startsWith(fence)) fence = null;
      else out.push(line);
      return;
    }
    if (opens) {
      fence = opens[1]!;
      return;
    }
    // Rules, table separators and link definitions carry no words.
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line) || /^\s{0,3}(=+|-+)\s*$/.test(line)) return void out.push("");
    if (!line.trim()) table = false;
    if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line)) return void (table = true);
    if (/^\s{0,3}\[[^\]]+\]:\s*\S+/.test(line)) return;
    let text = line
      .replace(/^\s{0,3}#{1,6}\s+/, "")
      .replace(/\s+#+\s*$/, "")
      // A callout's marker (`> [!TIP]`, ADR 0592) is no word of the text.
      .replace(/^\s*(>\s?)+\[![A-Za-zÄÖÜäöü]+\][ \t]*/, "")
      .replace(/^\s*(>\s?)+/, "")
      .replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "");
    const next = lines[i + 1] ?? "";
    const isRow = /^\s*\|/.test(line) || (line.includes("|") && (table || /^\s*\|?\s*:?-{3,}:?\s*\|/.test(next)));
    if (isRow) {
      text = text
        .trim()
        .replace(/^\|/, "")
        .replace(/(?<!\\)\|\s*$/, "")
        .split(/(?<!\\)\|/)
        .map((c) => c.trim())
        .filter(Boolean)
        .join(" · ");
    }
    out.push(inline(text).trimEnd());
  });
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Inline Markdown of one line as its words; code spans keep their text untouched. */
function inline(text: string): string {
  return text
    .split(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/)
    .map((part, i) => (i % 3 === 2 ? part : i % 3 === 1 ? "" : words(part)))
    .join("");
}

function words(text: string): string {
  // Escaped signs are no Markdown: kept aside (as private-use characters) until the rest is done.
  return text
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, (_m, c: string) => String.fromCharCode(0xe000 + c.charCodeAt(0)))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/<((?:https?|mailto):[^>\s]+)>/gi, "$1")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/:mascot-[a-z-]+:/g, "")
    .replace(/\[picture:[^\]]+\]/g, "")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
    .replace(/\*(?=[^\s*])([^*]*?[^\s*])\*/g, "$1")
    .replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_])_(?!\w)/g, "$1$2")
    .replace(/[-]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000))
    .replace(/[ \t]{2,}/g, " ");
}

/** The number of words a reader reads, without the Markdown signs (for a lesson's minutes). */
export function markdownWords(markdown: string): number {
  return markdownToPlain(markdown)
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
