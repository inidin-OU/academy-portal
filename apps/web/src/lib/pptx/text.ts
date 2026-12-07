/**
 * A PowerPoint shape's text as a rich document: paragraphs, runs with their marks, bullets and numbered
 * lists, and run sizes relative to the box's usual size. Its own part so the importer stays readable.
 */
import { richText, type RichNode } from "@academy/contracts";
import { colourOf } from "./colours";
import type { Context } from "./context";
import { A, deep, kid, kids, num } from "./xml";

/** How a shape's paragraphs read by default: as a title, and whether they are bullets unless they say not. */
interface TextKind {
  isTitle: boolean;
  bulletsByDefault: boolean;
}

/** One paragraph read: its block, the list it belongs to (if it is a list item) and whether it holds any run. */
interface Paragraph {
  block: RichNode;
  list: "bulletList" | "orderedList" | null;
  hasRuns: boolean;
}

/** Text of a shape as a rich document, and its usual font size (points). */
export function textOf(
  body: Element,
  ctx: Context,
  ph: { type: string } | null,
): { doc: RichNode; size: number } | null {
  const isTitle = ph?.type === "title" || ph?.type === "ctrTitle";
  const bulletsByDefault = ph !== null && (ph.type === "body" || ph.type === "obj");
  const defaultSize = isTitle ? 40 : ph ? 24 : 18;
  const sizes: number[] = [];
  const blocks: RichNode[] = [];
  let list: RichNode | null = null;

  for (const p of kids(body, A, "p")) {
    const para = paragraphOf(p, ctx, { isTitle, bulletsByDefault }, sizes);
    if (para.list) {
      if (!list || list.type !== para.list) {
        list = { type: para.list, content: [] };
        blocks.push(list);
      }
      list.content!.push({ type: "listItem", content: [{ ...para.block, type: "paragraph" }] });
    } else {
      list = null;
      if (para.hasRuns || blocks.length) blocks.push(para.block);
    }
  }
  const doc: RichNode = { type: "doc", content: blocks };
  if (!richText(doc).trim()) return null;
  // Run sizes become multiples of the box's usual size, so the text scales with the slide.
  const usual = sizes.length
    ? sizes.sort((a, b) => sizes.filter((s) => s === b).length - sizes.filter((s) => s === a).length)[0]!
    : defaultSize;
  return { doc: relative(doc, usual), size: usual };
}

/** A paragraph as a heading (titles) or paragraph block, and the list kind it goes in when it is a bullet. */
function paragraphOf(p: Element, ctx: Context, kind: TextKind, sizes: number[]): Paragraph {
  const pPr = kid(p, A, "pPr");
  const textAlign = alignOf(pPr?.getAttribute("algn"));
  const runs = runsOf(p, ctx, sizes);
  const explicitBullet = pPr && (kid(pPr, A, "buChar") || kid(pPr, A, "buAutoNum"));
  const noBullet = pPr && kid(pPr, A, "buNone");
  const bullet = runs.length > 0 && !kind.isTitle && !noBullet && (explicitBullet || kind.bulletsByDefault);
  const numbered = Boolean(pPr && kid(pPr, A, "buAutoNum"));
  const block: RichNode = kind.isTitle
    ? { type: "heading", attrs: { level: 1, textAlign }, content: runs }
    : { type: "paragraph", attrs: { textAlign }, content: runs };
  return { block, list: bullet ? (numbered ? "orderedList" : "bulletList") : null, hasRuns: runs.length > 0 };
}

/** A paragraph's alignment attribute as a text alignment, or null for PowerPoint's default (left). */
function alignOf(algn: string | null | undefined) {
  return algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : null;
}

/** The runs and line breaks of a paragraph; each run's size (points) is added to `sizes`. */
function runsOf(p: Element, ctx: Context, sizes: number[]): RichNode[] {
  const runs: RichNode[] = [];
  for (const r of p.children) {
    if (r.localName === "br") runs.push({ type: "hardBreak" });
    if (r.localName !== "r" && r.localName !== "fld") continue;
    const run = runOf(r, ctx, sizes);
    if (run) runs.push(run);
  }
  return runs;
}

/** One run with its marks (bold, italic, underline, strike, colour and size), or null when it holds no text. */
function runOf(r: Element, ctx: Context, sizes: number[]): RichNode | null {
  const text = deep(r, A, "t")?.textContent ?? "";
  if (!text) return null;
  const marks = marksOf(kid(r, A, "rPr"), ctx, sizes);
  return { type: "text", text: text.slice(0, 10_000), ...(marks.length ? { marks } : {}) };
}

/** A run's marks from its properties; its size (points) is added to `sizes`. */
function marksOf(rPr: Element | null, ctx: Context, sizes: number[]): NonNullable<RichNode["marks"]> {
  const marks: NonNullable<RichNode["marks"]> = [];
  if (rPr?.getAttribute("b") === "1") marks.push({ type: "bold" });
  if (rPr?.getAttribute("i") === "1") marks.push({ type: "italic" });
  const u = rPr?.getAttribute("u");
  if (u && u !== "none") marks.push({ type: "underline" });
  const strike = rPr?.getAttribute("strike");
  if (strike && strike !== "noStrike") marks.push({ type: "strike" });
  const size = rPr?.getAttribute("sz") ? num(rPr.getAttribute("sz")) / 100 : null;
  if (size) sizes.push(size);
  const color = colourOf(kid(rPr, A, "solidFill"), ctx.theme);
  if (color || size)
    marks.push({ type: "textStyle", attrs: { color: color ?? null, fontSize: size ? `__${size}` : null } });
  return marks;
}

/** A node with its run sizes (marked `__<points>`) as multiples of the usual size; the usual size itself drops. */
function relative(n: RichNode, usual: number): RichNode {
  return {
    ...n,
    ...(n.content ? { content: n.content.map((c) => relative(c, usual)) } : {}),
    ...(n.marks
      ? {
          marks: n.marks.map((m) => relativeMark(m, usual)).filter((m): m is NonNullable<typeof m> => m !== null),
        }
      : {}),
  };
}

/** A text style mark with its size relative to the usual size; null when it is left with neither colour nor size. */
function relativeMark(m: NonNullable<RichNode["marks"]>[number], usual: number) {
  if (m.type !== "textStyle") return m;
  const raw = m.attrs?.fontSize;
  const fs = typeof raw === "string" && raw.startsWith("__") ? Number(raw.slice(2)) : null;
  const attrs = {
    color: m.attrs?.color ?? null,
    fontSize: fs && Math.abs(fs - usual) > 0.5 ? `${Math.round((fs / usual) * 100) / 100}em` : null,
  };
  return attrs.color || attrs.fontSize ? { ...m, attrs } : null;
}
