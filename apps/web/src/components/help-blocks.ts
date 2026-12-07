/**
 * How the help lays out what the handbooks write as plain lists, so a page reads in parts rather than
 * as one run of text: a list of "**Field:** what it does" becomes a two-column list (dl), the name on
 * the left. Works on the Markdown tree (remark), before it becomes HTML. Also what a folded section
 * shows of itself (help-sections.tsx).
 */

/** A Markdown tree node, as far as these plugins need it. */
export interface MdNode {
  type: string;
  name?: string;
  value?: string;
  ordered?: boolean | null;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

/** A list item's name and the rest of its first paragraph: "**Name:** text" or "**Name**: text". */
export function fieldOf(item: MdNode): { name: MdNode[]; rest: MdNode[] } | null {
  const para = item.children?.[0];
  if (para?.type !== "paragraph") return null;
  const [first, ...after] = para.children ?? [];
  if (first?.type !== "strong") return null;
  const inner = first.children ?? [];
  const last = inner[inner.length - 1];
  if (last?.type === "text" && last.value?.trimEnd().endsWith(":")) {
    const name = [...inner.slice(0, -1), { ...last, value: last.value.trimEnd().slice(0, -1) }];
    const [next, ...more] = after;
    return { name, rest: next?.type === "text" ? [{ ...next, value: next.value?.trimStart() }, ...more] : after };
  }
  const next = after[0];
  if (next?.type === "text" && /^\s*:/.test(next.value ?? ""))
    return {
      name: inner,
      rest: [{ ...next, value: (next.value ?? "").replace(/^\s*:\s*/, "") }, ...after.slice(1)],
    };
  return null;
}

const as = (hName: string, className?: string) => ({
  hName,
  hProperties: className ? { className: [className] } : {},
});

/** A list most of whose items name a field, as a dl: each item a row of name (dt) and text (dd). */
function asFields(list: MdNode) {
  list.data = as("dl", "help-fields");
  for (const item of list.children ?? []) {
    const field = fieldOf(item);
    const blocks = item.children?.slice(1) ?? [];
    item.data = as("div", "help-field");
    item.children = field
      ? [
          { type: "paragraph", data: as("dt"), children: field.name },
          { type: "paragraph", data: as("dd"), children: [...field.rest, ...blocks] },
        ]
      : [
          {
            type: "paragraph",
            data: as("dd", "help-field-wide"),
            children: [...(item.children?.[0]?.children ?? []), ...blocks],
          },
        ];
  }
}

/** remark: lists of fields become two columns. */
export function remarkFields() {
  const walk = (node: MdNode) => {
    for (const child of node.children ?? []) {
      walk(child);
      if (child.type !== "list" || child.ordered) continue;
      const items = child.children ?? [];
      if (items.filter((i) => fieldOf(i)).length * 2 > items.length) asFields(child);
    }
  };
  return (tree: MdNode) => walk(tree);
}

/** The words of a Markdown line without its marks: **bold**, `code`, [links](…). */
const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .trim();

/** Text up to its first full stop, at most `max` characters. */
function firstSentence(text: string, max = 180): string {
  const stop = text.search(/\.(\s|$)/);
  const sentence = stop > 0 ? text.slice(0, stop + 1) : text;
  return sentence.length > max ? `${sentence.slice(0, max - 3)}…` : sentence;
}

const NOT_TEXT = /^(\s|#|!\[|:::|[-*|]\s|\d+\.\s|\*\*Where:\*\*)/;
const ITEM = /^(?:[-*]|\d+\.)\s+(.*)$/;

/** The lines of the first paragraph of plain text: not a heading, picture, list, table or tip. */
function firstParagraph(lines: string[]): { start: number; end: number } {
  let aside = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? "";
    // A tip's text isn't the section's.
    if (l.startsWith(":::")) aside = l.trim() !== ":::";
    if (aside || !l.trim() || NOT_TEXT.test(l)) continue;
    let end = i + 1;
    while ((lines[end] ?? "").trim() && !NOT_TEXT.test(lines[end] ?? "")) end++;
    return { start: i, end };
  }
  return { start: -1, end: -1 };
}

/** The items of the first list from line `from` on (top level only, a wrapped item's lines joined). */
function listItems(lines: string[], from: number): string[] {
  const items: string[] = [];
  for (let i = from; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const item = ITEM.exec(line)?.[1];
    if (item !== undefined) items.push(item);
    else if (/^\s+\S/.test(line) && items.length) items[items.length - 1] += ` ${line.trim()}`;
    else if (line.trim() && items.length) break;
  }
  return items;
}

/** The bold names of a list's items, when most items have one. */
function namesOf(items: string[]): string[] {
  const names = items.flatMap((x) => {
    const bold = /^\*\*([^*]+?):?\*\*/.exec(x)?.[1];
    return bold ? [bold.replace(/:$/, "")] : [];
  });
  return names.length * 2 > items.length ? names.slice(0, 6) : [];
}

/**
 * What a folded section shows under its title: the headings in it; else its first sentence (one ending
 * in ":" with the names of the list after it); for a section that starts with a list, the names of its
 * fields or its first item's first sentence.
 */
export function summaryOf(body: string): string {
  const parts = [...body.matchAll(/^###\s+(.+)$/gm)].map((m) => plain(m[1] ?? ""));
  if (parts.length > 1) return parts.join(" · ");
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const { start, end } = firstParagraph(lines);
  const listFirst = lines.findIndex((l) => ITEM.test(l));
  if (start < 0 || (listFirst >= 0 && listFirst < start && !parts.length)) {
    if (listFirst < 0) return parts.join(" · ");
    const items = listItems(lines, listFirst);
    const names = namesOf(items);
    return names.length ? names.join(" · ") : firstSentence(plain(items[0] ?? ""), 160);
  }
  const sentence = firstSentence(plain(lines.slice(start, end).join(" ").replace(/\s+/g, " ")));
  if (!sentence.endsWith(":")) return sentence;
  const names = namesOf(listItems(lines, end));
  return names.length ? `${sentence} ${names.join(", ")}` : `${sentence.slice(0, -1)} …`;
}

/** A page split at its `##` headings: the text before the first one, then each section's title and text. */
export function splitSections(markdown: string): { intro: string; sections: { title: string; body: string }[] } {
  const parts = markdown.replace(/\r\n/g, "\n").split(/\n(?=## )/);
  const intro = parts[0]?.startsWith("## ") === false ? (parts.shift() ?? "") : "";
  return {
    intro,
    sections: parts.map((part) => ({
      title: (/^## (.+)$/m.exec(part)?.[1] ?? "").trim(),
      body: part.replace(/^## .+\n?/, ""),
    })),
  };
}
