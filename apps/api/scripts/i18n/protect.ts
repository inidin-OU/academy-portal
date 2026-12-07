/**
 * What DeepL may and may not touch in a catalog text (ADR 0240). A text goes out as XML:
 * - `{name}` placeholders become `<ph n="name"/>`, which DeepL may move but not change;
 * - marked parts (`<em>…</em>`, `<terms>…</terms>`, ADR 0239) stay tags, so their words are translated with
 *   the sentence and the part can move;
 * - line breaks become `<br/>`;
 * - names that are never translated (Academy, Microsoft Teams …) go inside `<keep>…</keep>`;
 * - everything else is escaped.
 * A text with an ICU plural is sent once per plural category of the target language, as a whole
 * sentence with a sample number, and put back together as one plural with the sentence in each branch.
 * A Mermaid diagram (a canvas template) is never sent whole: only its labels go out, one text each, and
 * are put back between the untouched code, so keywords, ids, arrows and indentation stay as they are.
 */

const PLACEHOLDER = /\{(\w+)\}/g;
const TAG = /<\/?(\w+)>/g;

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** The marked parts of a text (its own tags), so they are kept as tags and not escaped. */
function markedTags(text: string): Set<string> {
  const names = new Set<string>();
  for (const m of text.matchAll(/<(\w+)>[\s\S]*?<\/\1>/g)) names.add(m[1]!);
  return names;
}

/** Wraps the words that are never translated, longest first, whole words only. */
function keepTerms(xml: string, keep: readonly string[]): string {
  const terms = [...keep].sort((a, b) => b.length - a.length);
  if (!terms.length) return xml;
  const re = new RegExp(
    `(?<![\\w-])(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-])`,
    "g",
  );
  // Only in text, not inside tags.
  return xml
    .split(/(<[^>]+>)/)
    .map((part) => (part.startsWith("<") ? part : part.replace(re, "<keep>$1</keep>")))
    .join("");
}

/** A catalog text (without plural) as XML for DeepL. */
export function protect(text: string, keep: readonly string[] = []): string {
  const own = markedTags(text);
  let out = "";
  let at = 0;
  // Walk the text: own tags stay, placeholders become <ph/>, the rest is escaped.
  const token = /<\/?(\w+)>|\{(\w+)\}|\n/g;
  for (let m = token.exec(text); m; m = token.exec(text)) {
    out += escapeXml(text.slice(at, m.index));
    if (m[0] === "\n") out += "<br/>";
    else if (m[2]) out += `<ph n="${m[2]}"/>`;
    else if (own.has(m[1]!)) out += m[0];
    else out += escapeXml(m[0]);
    at = m.index + m[0].length;
  }
  out += escapeXml(text.slice(at));
  return keepTerms(out, keep);
}

/** DeepL's XML back to a catalog text. */
export function unprotect(xml: string): string {
  return unescapeXml(
    xml
      .replace(/<\/?keep>/g, "")
      .replace(/<br\s*\/>/g, "\n")
      .replace(/<ph n="(\w+)"\s*\/>/g, "{$1}"),
  );
}

/** Placeholders and marked parts of a text, to check a translation kept them all. */
export function shape(text: string): { placeholders: string[]; tags: string[] } {
  // A plural branch of one word ("one {day}") is text, not a placeholder.
  const plain = text.replace(/(=\d+|zero|one|two|few|many|other)\s*\{/g, "$1 [");
  return {
    placeholders: [
      ...new Set([...plain.matchAll(PLACEHOLDER), ...text.matchAll(/\{(\w+)\s*,\s*plural\s*,/g)].map((m) => m[1]!)),
    ].sort(),
    tags: [...markedTags(text)].sort(),
  };
}

// ── Plurals ──────────────────────────────────────────────────────────────────

export interface Plural {
  variable: string;
  /** Text before and after the plural, and its branches (`=0`, `one`, `other` …). */
  before: string;
  after: string;
  branches: Map<string, string>;
}

function findClose(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** The text's plural, when it has exactly one at the top level; null without, "many" with more. */
export function pluralOf(text: string): Plural | null | "many" {
  let found: Plural | null = null;
  for (let i = text.indexOf("{"); i >= 0; i = text.indexOf("{", i + 1)) {
    const close = findClose(text, i);
    if (close < 0) break;
    const m = /^\{\s*(\w+)\s*,\s*plural\s*,([\s\S]*)\}$/.exec(text.slice(i, close + 1));
    if (m) {
      if (found) return "many";
      const branches = new Map<string, string>();
      const body = m[2]!;
      let j = 0;
      while (j < body.length) {
        const open = body.indexOf("{", j);
        if (open < 0) break;
        const end = findClose(body, open);
        if (end < 0) break;
        branches.set(body.slice(j, open).trim(), body.slice(open + 1, end));
        j = end + 1;
      }
      found = { variable: m[1]!, before: text.slice(0, i), after: text.slice(close + 1), branches };
    }
    i = close;
  }
  return found;
}

/** A sample number for each plural category of a language (Latvian "zero" is 10, not 0). */
export function samples(locale: string): Map<string, number> {
  const rules = new Intl.PluralRules(locale);
  const out = new Map<string, number>();
  // Whole numbers first; a category only fractions reach (Polish "other") gets one.
  for (const n of [...Array.from({ length: 119 }, (_, i) => i + 2), 1, 0, 1.5, 0.5, 2.5]) {
    const category = rules.select(n);
    if (!out.has(category)) out.set(category, n);
  }
  return out;
}

/**
 * The whole sentences to translate for a plural text in a language: one per category of that
 * language (and `=0` when the English has one), each with its sample number marked as `<num>`.
 */
export function pluralSentences(p: Plural, locale: string): { branch: string; text: string }[] {
  const en = new Intl.PluralRules("en");
  const branchFor = (n: number) =>
    p.branches.get(`=${n}`) ?? p.branches.get(en.select(n)) ?? p.branches.get("other") ?? "";
  const sentence = (branch: string, n: number | null) =>
    `${p.before}${n === null ? branch : branch.replace(/#/g, `\u0000${n}\u0001`)}${p.after}`;
  const out: { branch: string; text: string }[] = [];
  if (p.branches.has("=0")) out.push({ branch: "=0", text: sentence(p.branches.get("=0")!, null) });
  for (const [category, n] of samples(locale)) out.push({ branch: category, text: sentence(branchFor(n), n) });
  return out;
}

// The number of a plural sentence between U+0000 and U+0001, and between U+0002 and U+0003 once
// protect() has passed it: control characters, so no text of a sentence can look like them.
const SAMPLE_NUMBER = /\u0000([\d.]+)\u0001/g;
const KEPT_NUMBER = /\u0002([\d.]+)\u0003/g;

/** protect(), with the sample number of a plural sentence kept as `<num>`. */
export function protectSentence(text: string, keep: readonly string[] = []): string {
  return protect(text.replace(SAMPLE_NUMBER, "\u0002$1\u0003"), keep).replace(KEPT_NUMBER, "<num>$1</num>");
}

/** The translated sentences back into one plural: the number becomes `#` again. */
export function joinPlural(variable: string, translated: { branch: string; xml: string }[]): string {
  const branches = translated.map(
    ({ branch, xml }) => `${branch} {${unprotect(xml.replace(/<num>[^<]*<\/num>/g, "#"))}}`,
  );
  return `{${variable}, plural, ${branches.join(" ")}}`;
}

// ── Diagrams ─────────────────────────────────────────────────────────────────

const DIAGRAM =
  /^(flowchart|graph|mindmap|timeline|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|gantt|journey|pie)\b/;
// A node's or a subgraph's shape around its label, and an edge label between bars.
const SHAPE = /\|([^|\n]+)\||(?:\(\[|\[\[|\(\(|\[|\(|\{)([^[\](){}|\n]+)(?:\]\)|\]\]|\)\)|\]|\)|\})/g;

/** Where a diagram line's labels are, as [start, end) spans. */
function labelSpans(kind: string, line: string): [number, number][] {
  const spans: [number, number][] = [];
  const add = (start: number, text: string) => {
    const lead = text.length - text.trimStart().length;
    const body = text.trim();
    if (/\p{L}/u.test(body)) spans.push([start + lead, start + lead + body.length]);
  };
  const title = /^(\s*title\s+)(.+)$/.exec(line);
  if (title) {
    add(title[1]!.length, title[2]!);
    return spans;
  }
  const shapes = () => {
    for (const m of line.matchAll(SHAPE)) {
      const label = m[1] ?? m[2]!;
      add(m.index! + m[0].indexOf(label), label);
    }
  };
  if (kind === "flowchart" || kind === "graph") shapes();
  else if (kind === "mindmap") {
    if (SHAPE.test(line)) {
      SHAPE.lastIndex = 0;
      shapes();
    } else add(0, line);
  } else if (kind === "timeline") {
    let at = 0;
    for (const part of line.split(":")) {
      add(at, part);
      at += part.length + 1;
    }
  } else if (kind === "sequenceDiagram") {
    const named = /^(\s*(?:actor|participant)\s+\w+\s+as\s+)(.+)$/.exec(line);
    const said = /^([^:]*(?:->|--|Note\s)[^:]*:\s*)(.+)$/.exec(line);
    const block = /^(\s*(?:loop|alt|else|opt|par|and|critical|break|rect)\s+)(.+)$/.exec(line);
    const m = named ?? said ?? block;
    if (m) add(m[1]!.length, m[2]!);
  } else if (kind.startsWith("stateDiagram")) {
    const named = /^(\s*state\s+")([^"]+)"/.exec(line);
    const said = /^(\s*[\w*[\]]+(?:\s*-->\s*[\w*[\]]+)?\s*:\s*)(.+)$/.exec(line);
    const m = named ?? said;
    if (m) add(m[1]!.length, m[2]!);
  }
  return spans;
}

/**
 * A Mermaid diagram cut into code and labels: the even parts are code, the odd ones labels.
 * Null for a text that is not a diagram.
 */
export function diagramParts(text: string): string[] | null {
  const kind = DIAGRAM.exec(text)?.[1];
  if (!kind) return null;
  const parts: string[] = [];
  let code = "";
  text.split("\n").forEach((line, i) => {
    if (i > 0) code += "\n";
    let at = 0;
    for (const [start, end] of i === 0 ? [] : labelSpans(kind, line)) {
      code += line.slice(at, start);
      parts.push(code, line.slice(start, end));
      code = "";
      at = end;
    }
    code += line.slice(at);
  });
  parts.push(code);
  return parts;
}

/** A translated label made safe for its place in the diagram: no brackets, bars, quotes or colons. */
export function diagramLabel(text: string): string {
  return text
    .replace(/[[\](){}|":;\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export { TAG };
