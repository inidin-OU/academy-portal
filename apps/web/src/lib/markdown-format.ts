/**
 * Formatting of Markdown text in a plain text field (the course editor, ADR 0556): each action takes
 * the text and the selection and returns one edit — the range it replaces, what goes there and the
 * selection afterwards. The field applies it as typing, so undo (Ctrl+Z) takes it back.
 * Lesson texts stay Markdown (ADR 0008); these functions only write the subset the learners' view
 * shows: headings ## and ###, bold, italic, lists, quotes, code, links and tables.
 */

export interface Selection {
  start: number;
  end: number;
}

/** Replace `from`–`to` with `insert`; afterwards select `select` (positions in the new text). */
export interface Edit {
  from: number;
  to: number;
  insert: string;
  select: Selection;
}

export type InlineMark = "bold" | "italic" | "code";
export type LineFormat = "heading" | "subheading" | "bullet" | "numbered" | "quote";

const MARKS: Record<InlineMark, string> = { bold: "**", italic: "*", code: "`" };

/** The schemes a link may have (ADR 0556): the same as the learners' view lets through. */
export function linkAllowed(href: string): boolean {
  return /^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(href.trim());
}

/** Bold, italic or inline code around the selection, or taken away when it is already there. */
export function toggleInline(text: string, sel: Selection, mark: InlineMark): Edit {
  const m = MARKS[mark];
  const { start, end } = sel;
  const inner = text.slice(start, end);
  // Markers just outside the selection: take them away.
  if (surrounded(text, start, end, m, mark)) {
    return {
      from: start - m.length,
      to: end + m.length,
      insert: inner,
      select: { start: start - m.length, end: end - m.length },
    };
  }
  // Markers inside the selection's edges: take them away.
  if (inner.length >= 2 * m.length && inner.startsWith(m) && inner.endsWith(m) && markedOnly(inner, m, mark)) {
    const bare = inner.slice(m.length, inner.length - m.length);
    return { from: start, to: end, insert: bare, select: { start, end: start + bare.length } };
  }
  // A selection's spaces stay outside the markers ("**word** " not "**word **", which Markdown ignores).
  const lead = inner.length - inner.trimStart().length;
  const trail = inner.length - inner.trimEnd().length;
  const core = inner.trim();
  if (!core) {
    return { from: start, to: end, insert: `${inner}${m}${m}`, select: { start: end + m.length, end: end + m.length } };
  }
  const insert = `${inner.slice(0, lead)}${m}${core}${m}${inner.slice(inner.length - trail)}`;
  const s = start + lead + m.length;
  return { from: start, to: end, insert, select: { start: s, end: s + core.length } };
}

/** Whether `m` stands right before and after the range (for italic "*": not as half of "**"). */
function surrounded(text: string, start: number, end: number, m: string, mark: InlineMark): boolean {
  if (start < m.length || text.slice(start - m.length, start) !== m || text.slice(end, end + m.length) !== m)
    return false;
  if (mark !== "italic") return true;
  // "**bold**" around the selection is not italic, unless it is "***both***".
  const before = text.slice(0, start - 1);
  const after = text.slice(end + 1);
  const outerStars = (before.match(/\*+$/)?.[0].length ?? 0) + 1;
  const afterStars = (after.match(/^\*+/)?.[0].length ?? 0) + 1;
  return outerStars !== 2 && afterStars !== 2;
}

function markedOnly(inner: string, m: string, mark: InlineMark): boolean {
  if (mark !== "italic") return true;
  return !(inner.startsWith("**") && inner.endsWith("**")) || inner.startsWith("***");
}

/** The whole lines the selection touches. */
export function lineRange(text: string, sel: Selection): Selection {
  const start = text.lastIndexOf("\n", sel.start - 1) + 1;
  const endAt = sel.end > sel.start && text[sel.end - 1] === "\n" ? sel.end - 1 : sel.end;
  const nl = text.indexOf("\n", endAt);
  return { start, end: nl === -1 ? text.length : nl };
}

const HEADING = /^#{1,6}\s+/;
const BULLET = /^(\s*)[-*+]\s+(?:\[[ xX]\]\s+)?/;
const NUMBERED = /^(\s*)\d+[.)]\s+/;
const QUOTE = /^>\s?/;
const PREFIX: Record<LineFormat, RegExp> = {
  heading: /^##\s+/,
  subheading: /^###\s+/,
  bullet: BULLET,
  numbered: NUMBERED,
  quote: QUOTE,
};

/**
 * A heading, list or quote for every line the selection touches; taken away again when every
 * written line already has it. A heading replaces another heading level and a list or quote
 * marker; a list replaces the other list and a heading.
 */
export function toggleLines(text: string, sel: Selection, format: LineFormat): Edit {
  const range = lineRange(text, sel);
  const lines = text.slice(range.start, range.end).split("\n");
  const written = lines.filter((l) => l.trim());
  const has = written.length > 0 && written.every((l) => PREFIX[format].test(l));
  let n = 0;
  const out = lines.map((line) => {
    if (has) return line.replace(PREFIX[format], format === "bullet" || format === "numbered" ? "$1" : "");
    if (!line.trim() && lines.length > 1) return line;
    if (format === "heading" || format === "subheading") {
      const bare = line.replace(QUOTE, "").replace(BULLET, "").replace(NUMBERED, "").replace(HEADING, "");
      return `${format === "heading" ? "##" : "###"} ${bare.trimStart()}`;
    }
    if (format === "quote") return `> ${line}`;
    const indent = line.match(/^\s*/)?.[0] ?? "";
    const rest = line.replace(HEADING, "").replace(BULLET, "").replace(NUMBERED, "").trimStart();
    n += 1;
    return `${indent}${format === "bullet" ? "-" : `${n}.`} ${rest}`;
  });
  const insert = out.join("\n");
  if (lines.length === 1) {
    // One line: the cursor keeps its place in the line's text.
    const shift = insert.length - (lines[0] ?? "").length;
    const cursorStart = Math.max(range.start, Math.min(range.start + insert.length, sel.start + shift));
    const cursorEnd = Math.max(range.start, Math.min(range.start + insert.length, sel.end + shift));
    return { from: range.start, to: range.end, insert, select: { start: cursorStart, end: cursorEnd } };
  }
  return { from: range.start, to: range.end, insert, select: { start: range.start, end: range.start + insert.length } };
}

/** Puts `block` on lines of its own, with an empty line before and after it. */
function asBlock(text: string, sel: Selection, block: string, selectInBlock: Selection): Edit {
  const before = text.slice(0, sel.start);
  const after = text.slice(sel.end);
  const lead = !before ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = !after ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const at = sel.start + lead.length;
  return {
    from: sel.start,
    to: sel.end,
    insert: `${lead}${block}${trail}`,
    select: { start: at + selectInBlock.start, end: at + selectInBlock.end },
  };
}

/** A code block around the selected lines (or an empty one), its content selected. */
export function codeBlock(text: string, sel: Selection): Edit {
  const range = sel.start === sel.end ? sel : lineRange(text, sel);
  const code = text.slice(range.start, range.end);
  const fence = /```/.test(code) ? "~~~" : "```";
  return asBlock(text, range, `${fence}\n${code}\n${fence}`, { start: 4, end: 4 + code.length });
}

/** A table with two columns, a header row and an empty row; the first header is selected. */
export function table(text: string, sel: Selection, column: (n: number) => string): Edit {
  const a = column(1);
  const b = column(2);
  const block = `| ${a} | ${b} |\n| --- | --- |\n|  |  |`;
  return asBlock(text, { start: sel.end, end: sel.end }, block, { start: 2, end: 2 + a.length });
}

/** A link to `href` on the selected words, or the address itself as the link's text. */
export function link(text: string, sel: Selection, href: string): Edit {
  const words = text.slice(sel.start, sel.end).replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
  const label = words || href;
  const target = href.trim().replace(/[()\s]/g, (c) => (c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c)));
  const insert = `[${label}](${target})`;
  return { from: sel.start, to: sel.end, insert, select: { start: sel.start + 1, end: sel.start + 1 + label.length } };
}

/** A picture's description as Markdown takes it: one line, no brackets (they would end it), at most 250 signs. */
export function pictureAlt(alt: string): string {
  return alt
    .replace(/[[\]\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 250);
}

/**
 * A picture on a line of its own where the cursor is (ADR 0562): `![description](address)`, the description
 * selected. Only one of our lesson pictures' addresses is put in; the editor gets it from the upload.
 */
export function picture(text: string, sel: Selection, alt: string, url: string): Edit {
  const words = pictureAlt(alt);
  return asBlock(text, { start: sel.end, end: sel.end }, `![${words}](${url})`, { start: 2, end: 2 + words.length });
}

/**
 * Enter at the end of a list item or quote: the next line gets the same marker (numbers count on);
 * Enter on an empty item ends the list. `null`: a normal Enter.
 */
export function continueList(text: string, sel: Selection): Edit | null {
  if (sel.start !== sel.end) return null;
  const lineStart = text.lastIndexOf("\n", sel.start - 1) + 1;
  const nl = text.indexOf("\n", sel.start);
  const lineEnd = nl === -1 ? text.length : nl;
  const line = text.slice(lineStart, lineEnd);
  if (inFence(text, lineStart)) return null;
  const marker = line.match(/^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?/) ?? line.match(/^(>)(\s?)/);
  if (!marker || sel.start < lineStart + marker[0].length) return null;
  if (!line.slice(marker[0].length).trim()) {
    // An empty item: the marker goes, the list ends.
    return { from: lineStart, to: lineEnd, insert: "", select: { start: lineStart, end: lineStart } };
  }
  let next: string;
  if (marker[1] === ">") next = "> ";
  else {
    const [, indent = "", sign = "", space = " ", task] = marker;
    const number = sign.match(/^(\d+)([.)])$/);
    next = `${indent}${number ? `${Number(number[1]) + 1}${number[2]}` : sign}${space}${task ? "[ ] " : ""}`;
  }
  const insert = `\n${next}`;
  return {
    from: sel.start,
    to: sel.end,
    insert,
    select: { start: sel.start + insert.length, end: sel.start + insert.length },
  };
}

/** Whether `at` lies inside a fenced code block. */
function inFence(text: string, at: number): boolean {
  return (text.slice(0, at).match(/^\s*(```|~~~)/gm) ?? []).length % 2 === 1;
}

/** Applies an edit to the text (what the field does when typing is not available). */
export function applyEdit(text: string, edit: Edit): string {
  return text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
}
