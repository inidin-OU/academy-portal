// Markdown laid out as PDF pages: headings, paragraphs, lists, tables, code and pictures, with embedded fonts.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { warnIgnored } from "../logging/ignored.js";

/**
 * The course exports' PDFs (ADR 0230 exports): a writer that flows text down pages, and the Markdown of a lesson
 * in it: headings, paragraphs, lists with their levels and numbers, code blocks as they are written, and tables.
 */

const require = createRequire(import.meta.url);
// DejaVu covers Latin, Greek and Cyrillic (as the certificates, ADR 0055); its monospaced cut for code.
let fonts: { regular: Uint8Array; bold: Uint8Array; mono: Uint8Array } | null = null;
const fontFiles = () =>
  (fonts ??= {
    regular: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf")),
    bold: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")),
    mono: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSansMono.ttf")),
  });

export interface PdfFonts {
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
}

/** Markdown to plain lines: links as "text (address)", emphasis and code marks dropped. */
export const plain = (s: string) =>
  s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/(\*\*|__|\*|_|`)/g, "")
    .trim();

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

// ── Markdown into blocks ──

export type MarkdownBlock =
  | { kind: "space" }
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  /** A list item: its level (0 at the left), its marker ("1." of a numbered list, else "") and text. */
  | { kind: "item"; level: number; number: string; text: string }
  /** A fenced code block, its lines as written (tabs as four spaces). */
  | { kind: "code"; lines: string[] }
  | { kind: "table"; header: string[]; rows: string[][] }
  /** A picture on a line of its own (`![what it shows](address)`, ADR 0562). */
  | { kind: "image"; alt: string; url: string };

/** A line that is only a picture. */
const PICTURE_LINE = /^\s*!\[([^\]\n]*)\]\(([^)\s]+)\)\s*$/;
const FENCE = /^\s*(```|~~~)/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/** The cells of a table row: `| a | b |` or `a | b`, an escaped `\|` kept in its cell. */
export function tableCells(line: string): string[] {
  const inner = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
}

const indentOf = (s: string) => s.replace(/\t/g, "    ").length;

/** A fenced code block from `start` (its opening fence) to its closing one, or to the end. */
function codeBlock(lines: string[], start: number): { block: MarkdownBlock; next: number } {
  const [, fence = "```"] = FENCE.exec(lines[start] ?? "") ?? [];
  const body: string[] = [];
  let i = start + 1;
  for (let line = lines[i]; line !== undefined && !line.trim().startsWith(fence); line = lines[++i])
    body.push(line.replace(/\t/g, "    "));
  return { block: { kind: "code", lines: body }, next: i + 1 };
}

/** A table from its header row at `start` (the rule follows it) to the last row with a `|`. */
function tableBlock(lines: string[], start: number): { block: MarkdownBlock; next: number } {
  const header = tableCells(lines[start] ?? "");
  const rows: string[][] = [];
  let i = start + 2;
  for (let line = lines[i]; line?.includes("|") && line.trim(); line = lines[++i]) rows.push(tableCells(line));
  return { block: { kind: "table", header, rows }, next: i };
}

/**
 * A lesson's Markdown as blocks to lay out. Lists keep their levels from the indentation (each deeper indentation one
 * level more) and a numbered list its numbers; a line indented under an item continues it.
 */
export function markdownBlocks(md: string): MarkdownBlock[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: MarkdownBlock[] = [];
  const indents: number[] = [];
  for (let i = 0; i < lines.length;) {
    const line = (lines[i] ?? "").trimEnd();
    if (FENCE.test(line)) {
      const { block, next } = codeBlock(lines, i);
      out.push(block);
      i = next;
      continue;
    }
    if (line.includes("|") && TABLE_RULE.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) {
      const { block, next } = tableBlock(lines, i);
      out.push(block);
      i = next;
      continue;
    }
    i++;
    out.push(...lineBlock(line, out.at(-1), indents));
  }
  return out;
}

/** A list item's level: each deeper indentation one more, back to the one it returns to. */
function levelOf(indents: number[], indent: number): number {
  while ((indents.at(-1) ?? -1) > indent) indents.pop();
  if ((indents.at(-1) ?? -1) < indent) indents.push(indent);
  return indents.length - 1;
}

/** One line that is no code block or table: what it adds (nothing for a rule, a continuation joins its item). */
function lineBlock(line: string, last: MarkdownBlock | undefined, indents: number[]): MarkdownBlock[] {
  if (!line.trim()) {
    indents.length = 0;
    return [{ kind: "space" }];
  }
  if (/^\s*---+\s*$/.test(line)) return [];
  const [picture, alt = "", url = ""] = PICTURE_LINE.exec(line) ?? [];
  if (picture) return [{ kind: "image", alt, url }];
  const [heading, hashes = "", title = ""] = /^(#{1,6})\s+(.*)$/.exec(line) ?? [];
  if (heading) return [{ kind: "heading", level: hashes.length, text: title }];
  const [item, space = "", marker = "", text = ""] = ITEM.exec(line) ?? [];
  if (item) {
    const number = /^\d/.test(marker) ? marker.replace(")", ".") : "";
    return [{ kind: "item", level: levelOf(indents, indentOf(space)), number, text }];
  }
  if (last?.kind === "item" && /^\s+\S/.test(line)) {
    last.text = `${last.text} ${line.trim()}`;
    return [];
  }
  return [{ kind: "paragraph", text: line.replace(/^\s*>\s?/, "") }];
}

// ── Laying out ──

const INK: [number, number, number] = [0.06, 0.09, 0.16];
const RULE = rgb(0.8, 0.83, 0.87);
const CODE_GROUND = rgb(0.95, 0.96, 0.97);
const BULLETS = ["•", "◦", "▪", "–"];

/** A writer that flows text down pages, starting a new page when one is full. */
export class Flow {
  private page!: PDFPage;
  private y = 0;
  constructor(
    private readonly doc: PDFDocument,
    private readonly fonts: PdfFonts,
    private readonly size: [number, number] = [595.28, 841.89],
    private readonly margin = 50,
    /** The pictures the text may show, by their address (embedded before the text is laid out). */
    private readonly images: ReadonlyMap<string, PDFImage> = new Map(),
  ) {
    this.newPage();
  }
  private get width() {
    return this.size[0] - 2 * this.margin;
  }
  newPage() {
    this.page = this.doc.addPage(this.size);
    this.y = this.size[1] - this.margin;
  }
  /** Room for `height` more on this page, else a new one. */
  private room(height: number) {
    if (this.y - height < this.margin) this.newPage();
  }
  text(
    s: string,
    opts: { bold?: boolean; size?: number; indent?: number; gap?: number; color?: [number, number, number] } = {},
  ) {
    const size = opts.size ?? 10.5;
    const font = opts.bold ? this.fonts.bold : this.fonts.regular;
    const indent = opts.indent ?? 0;
    for (const line of wrap(s, font, size, this.width - indent)) {
      this.room(size);
      this.y -= size * 1.35;
      this.page.drawText(line, { x: this.margin + indent, y: this.y, size, font, color: rgb(...(opts.color ?? INK)) });
    }
    this.y -= opts.gap ?? 3;
  }
  space(n = 8) {
    this.y -= n;
  }
  /** Markdown: headings, paragraphs, lists with their levels, code blocks and tables. */
  markdown(md: string) {
    for (const b of markdownBlocks(md)) {
      if (b.kind === "space") this.space(4);
      else if (b.kind === "heading") {
        this.space(4);
        this.text(plain(b.text), { bold: true, size: b.level <= 2 ? 13 : 11.5, gap: 4 });
      } else if (b.kind === "paragraph") this.text(plain(b.text));
      else if (b.kind === "item")
        this.text(`${b.number || BULLETS[Math.min(b.level, BULLETS.length - 1)]} ${plain(b.text)}`, {
          indent: 12 + 14 * b.level,
        });
      else if (b.kind === "code") this.code(b.lines);
      else if (b.kind === "image") this.image(b.url, b.alt);
      else this.table(b.header, b.rows);
    }
  }
  /**
   * A picture across the text's width at most (and at most half a page high), its description beneath; one that
   * isn't embedded (not the course's own) is its description only.
   */
  image(url: string, alt: string) {
    const picture = this.images.get(url);
    if (picture) {
      const scale = Math.min(1, this.width / picture.width, (this.size[1] - 2 * this.margin) / 2 / picture.height);
      const { width, height } = picture.scale(scale);
      this.space(4);
      this.room(height);
      this.y -= height;
      this.page.drawImage(picture, { x: this.margin, y: this.y, width, height });
      this.y -= 4;
    }
    if (alt.trim()) this.text(alt, { size: 9, color: [0.39, 0.45, 0.55] });
  }
  /** A code block in the monospaced cut on a light ground, its spaces kept; a long line goes on beneath. */
  code(lines: string[]) {
    const size = 8.5;
    const step = size * 1.3;
    const font = this.fonts.mono;
    const columns = Math.max(20, Math.floor((this.width - 12) / font.widthOfTextAtSize("M", size)));
    const shown = lines.flatMap((l) => (l.length ? (l.match(new RegExp(`.{1,${columns}}`, "g")) ?? [""]) : [""]));
    this.space(3);
    for (const line of shown) {
      this.room(step);
      this.page.drawRectangle({
        x: this.margin,
        y: this.y - step - 2,
        width: this.width,
        height: step,
        color: CODE_GROUND,
      });
      this.y -= step;
      this.page.drawText(line, { x: this.margin + 6, y: this.y + 1, size, font, color: rgb(...INK) });
    }
    this.y -= 6;
  }
  /** A table: the header in bold, columns of one width, each cell wrapped, the header again on a new page. */
  table(header: string[], rows: string[][]) {
    const columns = Math.max(header.length, ...rows.map((r) => r.length), 1);
    const head = this.tableRow(header, columns, true);
    this.space(3);
    this.room(head.height);
    this.drawRow(head);
    for (const cells of rows) {
      const row = this.tableRow(cells, columns, false);
      if (this.y - row.height < this.margin) {
        this.newPage();
        this.drawRow(head);
      }
      this.drawRow(row);
    }
    this.y -= 6;
  }
  /** A row's cells wrapped to their column, and its height. */
  private tableRow(cells: string[], columns: number, bold: boolean) {
    const size = 9;
    const pad = 4;
    const cell = this.width / columns;
    const font = bold ? this.fonts.bold : this.fonts.regular;
    const wrapped = Array.from({ length: columns }, (_, c) => wrap(plain(cells[c] ?? ""), font, size, cell - 2 * pad));
    const height = Math.max(...wrapped.map((w) => w.length)) * size * 1.3 + 2 * pad;
    return { wrapped, height, cell, font, size, pad };
  }
  private drawRow(r: ReturnType<Flow["tableRow"]>) {
    const top = this.y;
    r.wrapped.forEach((lines, c) => {
      const x = this.margin + c * r.cell;
      this.page.drawRectangle({
        x,
        y: top - r.height,
        width: r.cell,
        height: r.height,
        borderColor: RULE,
        borderWidth: 0.5,
      });
      lines.forEach((l, k) =>
        this.page.drawText(l, {
          x: x + r.pad,
          y: top - r.pad - (k + 1) * r.size * 1.3 + 2,
          size: r.size,
          font: r.font,
          color: rgb(...INK),
        }),
      );
    });
    this.y = top - r.height;
  }
}

/** A PDF laid out by `build`, in portrait A4 or landscape. */
export async function pdf(
  build: (flow: Flow, f: PdfFonts) => void,
  landscape = false,
  /** Pictures the text shows, by their address: JPEG or PNG bytes (ADR 0562). */
  pictures: ReadonlyMap<string, Uint8Array> = new Map(),
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const files = fontFiles();
  const f = {
    regular: await doc.embedFont(files.regular, { subset: true }),
    bold: await doc.embedFont(files.bold, { subset: true }),
    mono: await doc.embedFont(files.mono, { subset: true }),
  };
  const images = new Map<string, PDFImage>();
  for (const [url, bytes] of pictures) {
    // One that can't be read stays its description.
    const image = await (url.endsWith(".png") ? doc.embedPng(bytes) : doc.embedJpg(bytes)).catch(
      warnIgnored("commons.pdf-picture", "a picture the PDF can't embed stays its description", null),
    );
    if (image) images.set(url, image);
  }
  build(new Flow(doc, f, landscape ? [841.89, 595.28] : [595.28, 841.89], 50, images), f);
  return doc.save();
}
