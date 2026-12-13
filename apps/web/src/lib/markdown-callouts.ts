// Callout boxes in lesson texts (ADR 0592): a quote whose first line is `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`,
// `[!WARNING]` or `[!CAUTION]` (as on GitHub; German `[!HINWEIS]`, `[!TIPP]`, `[!MERKE]`, `[!ACHTUNG]`, `[!VORSICHT]`
// too) becomes a box of that kind. Still plain Markdown: no HTML is let through, only the quote is marked.

/** The kinds of callout, each with its own title, symbol and colour. */
export const calloutKinds = ["note", "tip", "important", "warning", "caution"] as const;
/** One kind of callout. */
export type CalloutKind = (typeof calloutKinds)[number];

/** The words a callout's first line may use, in English and German, for each kind. */
const WORDS: Record<string, CalloutKind> = {
  note: "note",
  info: "note",
  hinweis: "note",
  tip: "tip",
  tipp: "tip",
  important: "important",
  merke: "important",
  wichtig: "important",
  warning: "warning",
  achtung: "warning",
  warnung: "warning",
  caution: "caution",
  vorsicht: "caution",
  danger: "caution",
};

/** The marker at the start of a quote's first line, with the line break or spaces after it. */
const MARKER = /^\[!([A-Za-zÄÖÜäöü]+)\][ \t]*(?:\r?\n|$)/;

/** The kind a marker word names, or null. */
export function calloutKind(word: string): CalloutKind | null {
  return WORDS[word.toLowerCase()] ?? null;
}

type Node = {
  type: string;
  value?: string;
  children?: Node[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
};

/** The text a quote begins with, when its first paragraph begins with text. */
function openingText(quote: Node): { first: Node; text: Node & { value: string } } | null {
  const first = quote.children?.[0];
  const text = first?.type === "paragraph" ? first.children?.[0] : undefined;
  if (!first || text?.type !== "text" || typeof text.value !== "string") return null;
  return { first, text: text as Node & { value: string } };
}

/** Takes away what is left empty once the marker is gone: the text, a hard break after it, the paragraph. */
function dropEmpty(quote: Node, first: Node, text: Node) {
  const lines = first.children ?? [];
  if (!text.value) lines.shift();
  // The marker alone on its line, then a hard break: the break goes too.
  if (lines[0]?.type === "break") lines.shift();
  if (!lines.length) (quote.children ?? []).shift();
}

/** Marks one quote as a callout when its first line names a kind, and takes the marker out of its text. */
function mark(quote: Node) {
  const opening = openingText(quote);
  if (!opening) return;
  const found = MARKER.exec(opening.text.value);
  const kind = found ? calloutKind(found[1] ?? "") : null;
  if (!found || !kind) return;
  opening.text.value = opening.text.value.slice(found[0].length);
  dropEmpty(quote, opening.first, opening.text);
  quote.data = { ...quote.data, hName: "aside", hProperties: { dataCallout: kind } };
}

/** Walks the whole tree, quotes inside lists and quotes too. */
function walk(node: Node) {
  if (node.type === "blockquote") mark(node);
  for (const child of node.children ?? []) walk(child);
}

/** The remark plugin: callout boxes from marked quotes. */
export function remarkCallouts() {
  return (tree: Node) => walk(tree);
}
