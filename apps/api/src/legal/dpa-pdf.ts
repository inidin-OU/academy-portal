/** A contract with the organisation as a PDF (ADR 0257, 0260): the sections, then how and when it was accepted. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { DpaSection } from "@academy/contracts";
import { companyDateTime } from "../time/company.js";

const require = createRequire(import.meta.url);
const FONTS = {
  regular: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf")),
  bold: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")),
};

const PAGE: [number, number] = [595, 842];
const MARGIN = 56;
const WIDTH = PAGE[0] - 2 * MARGIN;
const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);

/** Splits text into lines that fit the width, keeping the text's own line breaks. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    let line = "";
    for (const word of raw.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        if (line) lines.push(line);
        const cut = cutWord(word, font, size, width);
        lines.push(...cut.pieces);
        line = cut.rest;
      }
    }
    lines.push(line);
  }
  return lines;
}

/**
 * A word longer than the width (an address) is cut where it must be: the pieces that fill the width,
 * then the rest, which starts the next line.
 */
export function cutWord(
  word: string,
  font: Pick<PDFFont, "widthOfTextAtSize">,
  size: number,
  width: number,
): { pieces: string[]; rest: string } {
  const letters = Array.from(word);
  const markWidths = new Map<string, number>();
  const transparent = (letter: string | undefined) => {
    if (letter === undefined || !/[\p{Mark}\u200c\u200d]/u.test(letter)) return false;
    if (!markWidths.has(letter)) markWidths.set(letter, font.widthOfTextAtSize(letter, size));
    return markWidths.get(letter) === 0;
  };
  const pieces: string[] = [];
  let start = 0;
  while (start < letters.length) {
    const remaining = letters.length - start;
    const prefix = (n: number) => letters.slice(start, start + n).join("");
    // Bound the search by the width of one line, even for a word spanning thousands of lines.
    let fit = 0;
    let limit = 1;
    while (font.widthOfTextAtSize(prefix(limit), size) <= width) {
      if (limit === remaining) return { pieces, rest: prefix(limit) };
      fit = limit;
      limit = Math.min(remaining, limit * 2);
    }
    while (limit - fit > 1) {
      const probe = fit + Math.floor((limit - fit) / 2);
      if (font.widthOfTextAtSize(prefix(probe), size) <= width) fit = probe;
      else limit = probe;
    }
    // A joining form or ligature may fit even though its unfinished prefix was too wide. The bundled
    // DejaVu faces have ligatures of up to three components. Look beyond the rejected boundary for their end.
    for (let next = limit + 1, rejected = 1; next <= remaining && rejected <= 3; next++) {
      // Zero-width marks and join controls between components do not end a shaping sequence.
      while (next < remaining && transparent(letters[start + next])) next++;
      if (font.widthOfTextAtSize(prefix(next), size) <= width) {
        fit = next;
        rejected = 0;
      } else rejected++;
    }
    if (fit === remaining) return { pieces, rest: prefix(fit) };
    const length = Math.max(1, fit);
    pieces.push(prefix(length));
    start += length;
  }
  return { pieces, rest: "" };
}

/** How one block of text is set: font, size, indent, width, the gap after it and its colour. */
interface LineOptions {
  font?: PDFFont;
  size?: number;
  x?: number;
  width?: number;
  gap?: number;
  color?: ReturnType<typeof rgb>;
}

interface ContractPdfInput {
  /** "Data Processing Agreement", "Terms for Organisations". */
  title: string;
  sections: DpaSection[];
  /** How it was accepted, or null for a draft not yet accepted. */
  acceptance: { signer: string; acceptedAt: Date; processor: string; sha256: string } | null;
  version: string;
  /** Where it is accepted: the operator's product name (ADR 0500). */
  product: string;
}

/** Renders the contract as a PDF: the sections with tables and lists, then its conclusion. */
export async function contractPdf(input: ContractPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(FONTS.regular, { subset: true });
  const bold = await doc.embedFont(FONTS.bold, { subset: true });
  doc.setTitle(`${input.title}, version ${input.version}`);
  doc.setProducer(input.product);

  let page: PDFPage = doc.addPage(PAGE);
  let y = PAGE[1] - MARGIN;
  const footer = () =>
    page.drawText(`${input.title} · version ${input.version}${input.acceptance ? "" : " · DRAFT, not accepted"}`, {
      x: MARGIN,
      y: 30,
      size: 8,
      font: regular,
      color: MUTED,
    });
  footer();
  const room = (h: number) => {
    if (y - h >= MARGIN) return;
    page = doc.addPage(PAGE);
    y = PAGE[1] - MARGIN;
    footer();
  };
  const lines = (text: string, opts: LineOptions = {}) => {
    const font = opts.font ?? regular,
      size = opts.size ?? 9.5,
      x = opts.x ?? MARGIN,
      lead = size * 1.35;
    for (const l of wrap(text, font, size, opts.width ?? WIDTH)) {
      room(lead);
      y -= lead;
      page.drawText(l, { x, y, size, font, color: opts.color ?? INK });
    }
    y -= opts.gap ?? 4;
  };
  const table = (head: string[], rows: string[][]) => {
    const n = head.length;
    // The first column of a narrow table is a number: give it little room.
    const widths = n === 3 && head[0] === "No." ? [24, 120, WIDTH - 144] : Array.from({ length: n }, () => WIDTH / n);
    const size = 8.5,
      lead = size * 1.35;
    for (const [r, row] of [head, ...rows].entries()) {
      const font = r === 0 ? bold : regular;
      const cells = row.map((c, i) => wrap(c, font, size, widths[i]! - 6));
      const h = Math.max(...cells.map((c) => c.length)) * lead + 6;
      room(h);
      let x = MARGIN;
      for (const [i, c] of cells.entries()) {
        page.drawRectangle({
          x,
          y: y - h,
          width: widths[i]!,
          height: h,
          borderColor: rgb(0.85, 0.88, 0.92),
          borderWidth: 0.5,
        });
        c.forEach((l, k) => page.drawText(l, { x: x + 3, y: y - 3 - (k + 1) * lead + 2, size, font, color: INK }));
        x += widths[i]!;
      }
      y -= h;
    }
    y -= 8;
  };

  for (const [i, s] of input.sections.entries()) {
    room(40);
    y -= i === 0 ? 0 : 8;
    lines(s.title, { font: bold, size: i === 0 ? 16 : 11.5, gap: 6 });
    for (const item of s.items) {
      if (item.kind === "p") lines(item.text);
      else if (item.kind === "list")
        for (const li of item.items) lines(`•  ${li}`, { x: MARGIN + 10, width: WIDTH - 10, gap: 2 });
      else table(item.head, item.rows);
    }
  }

  room(90);
  y -= 12;
  lines("Conclusion", { font: bold, size: 11.5, gap: 6 });
  if (input.acceptance) {
    const a = input.acceptance;
    lines(
      `Accepted electronically in ${input.product} on behalf of the organisation by ${a.signer} on ${companyDateTime(a.acceptedAt)}.`,
    );
    lines(`Offered for acceptance by ${a.processor} in ${input.product}.`);
    lines(`SHA-256 of the accepted text: ${a.sha256}`, { size: 8, color: MUTED });
  } else {
    lines(
      `Draft. This takes effect once a global administrator of the organisation accepts it in ${input.product} (Admin → Organisation → Contracts).`,
      { color: MUTED },
    );
  }
  return doc.save();
}
