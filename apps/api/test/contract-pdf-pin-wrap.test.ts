// Pins how the contract PDF (legal/dpa-pdf.ts) sets text before cutting an overlong word becomes its own step: a
// word wider than the page (an address) is cut into full lines, in a paragraph, a list and a table cell. The count
// of text lines drawn on each page is fixed for this input.
import { inflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { expect, it } from "vitest";
import { PDFArray, PDFDocument, type PDFRawStream } from "pdf-lib";
import { contractPdf, cutWord } from "../src/legal/dpa-pdf.js";

it("bounds the text measured for very long words and keeps full Unicode characters together", () => {
  const word = "a😀".repeat(4_000);
  let measured = 0;
  const font = {
    widthOfTextAtSize: (text: string) => {
      const length = Array.from(text).length;
      measured += length;
      return length;
    },
  };
  const { pieces, rest } = cutWord(word, font, 10, 31);
  expect([...pieces, rest].join("")).toBe(word);
  expect(pieces.every((part) => Array.from(part).length === 31)).toBe(true);
  expect(Array.from(rest)).toHaveLength(2);
  expect(measured).toBeLessThan(80_000);
  expect(cutWord("😀", font, 10, 0)).toEqual({ pieces: ["😀"], rest: "" });
  // A font can give a combining mark a visible advance or substitute its missing-glyph box.
  const marks = "ः".repeat(4_000);
  measured = 0;
  const split = cutWord(marks, font, 10, 31);
  expect([...split.pieces, split.rest].join("")).toBe(marks);
  expect(measured).toBeLessThan(40_000);
});

it.each(["DejaVuSans.ttf", "DejaVuSans-Bold.ttf"])(
  "keeps Latin, Cyrillic and Arabic line endings in %s",
  async (file) => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(
      readFileSync(createRequire(import.meta.url).resolve(`dejavu-fonts-ttf/ttf/${file}`)),
    );
    const width = (text: string) => font.widthOfTextAtSize(text, 10);
    expect(width("ل")).toBeGreaterThan(width("لا"));
    for (const part of ["Hauptstraße", "Łódź", "Ленинград", "لا", "لََّّّا"]) {
      expect(cutWord(part.repeat(2), font, 10, width(part))).toEqual({ pieces: [part], rest: part });
    }
    expect(cutWord("سلامسلام", font, 10, width("سلا"))).toEqual({ pieces: ["سلا", "م", "سلا"], rest: "م" });
  },
);

it("cuts an overlong word into full lines, and draws the same lines on each page", async () => {
  const word = "Hauptstraße".repeat(60);
  const bytes = await contractPdf({
    title: "Data Processing Agreement",
    product: "Academy",
    version: "pin-1",
    acceptance: null,
    sections: [
      {
        title: "Long words",
        items: [
          { kind: "p", text: `Address: ${word} and then ordinary words follow here.` },
          { kind: "list", items: [word, "short"] },
          {
            kind: "table",
            head: ["No.", "Measure", "How"],
            rows: [
              ["1", word, word],
              ["2", "a", "b"],
            ],
          },
        ],
      },
    ],
  });
  const doc = await PDFDocument.load(bytes);
  const linesPerPage = doc.getPages().map((page) => {
    const contents = page.node.Contents()!;
    const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
    const text = streams.map((s) => inflateSync((s as PDFRawStream).contents).toString("latin1")).join(" ");
    return text.split(" Tj").length - 1;
  });
  expect(linesPerPage).toEqual([67, 4]);
}, 120_000);
