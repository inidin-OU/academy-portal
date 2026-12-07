import type { KnowledgeReadGap } from "@academy/contracts";
import { pdfPageCount } from "./pdf-pages.js";
import { addGap, markPages } from "./read-gaps.js";
import { XmlStream } from "./tables/xml.js";
import { entryText, zipEntries, type ZipEntry } from "./tables/zip.js";

/**
 * What a file Docling reads whole is counted in (ADR 0511): a PDF's pages, a presentation's slides.
 * The count turns Docling's page breaks into places and shows pages that gave no text. Docling leaves
 * a presentation's speaker notes out of its Markdown (they are a layer of their own): the platform
 * reads them itself and puts them with their slide (ADR 0529); only notes it couldn't read are counted.
 */
export interface Counted {
  unit: "page" | "slide";
  /** Null: the pages couldn't be counted. */
  count: number | null;
  /** Slides with a notes page (presentations). */
  notes: number;
}

export async function counted(path: string, ext: string): Promise<Counted | null> {
  if (ext === "pdf") return { unit: "page", count: await pdfPageCount(path), notes: 0 };
  if (ext !== "pptx") return null;
  try {
    // Names from the central directory only: nothing is unpacked.
    const names = zipEntries(path).map((e) => e.name);
    const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length;
    const notes = names.filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n)).length;
    return { unit: "slide", count: slides || null, notes };
  } catch {
    return { unit: "slide", count: null, notes: 0 };
  }
}

/** A presentation's speaker notes: by slide (as the presentation numbers them), and how many couldn't be read. */
export interface SlideNotes {
  bySlide: Map<number, string>;
  unread: number;
}

/** What one part of a presentation may unpack to here: notes and relations are small. */
const NOTES_PART_BYTES = 8 * 1048576;
/** Text kept of one slide's notes at most. */
const NOTES_CHARS = 20_000;

/**
 * The speaker notes of a PPTX (ADR 0529), slide by slide in the order the presentation shows them
 * (`ppt/presentation.xml`, its slide list), each slide's notes page found through the slide's
 * relations. Only the notes' text placeholder is read (not the slide picture, number, header or
 * footer of the notes page). The file was checked before (types, active parts, sizes). Null when the
 * presentation's parts can't be read at all.
 */
export async function slideNotes(path: string): Promise<SlideNotes | null> {
  let parts: Map<string, ZipEntry>;
  try {
    parts = new Map(zipEntries(path).map((e) => [e.name, e]));
  } catch {
    return null;
  }
  const out: SlideNotes = { bySlide: new Map(), unread: 0 };
  let slides: string[];
  try {
    slides = await slideOrder(path, parts);
  } catch {
    return null;
  }
  for (const [i, slide] of slides.entries()) {
    const relsName = slide.replace(/([^/]+)$/, "_rels/$1.rels");
    let notesPart: string | null = null;
    try {
      const rels = parts.get(relsName);
      if (!rels) continue;
      notesPart =
        (await relations(path, rels, dirOf(slide))).find((r) => r.type.endsWith("/notesSlide"))?.target ?? null;
      const entry = notesPart ? parts.get(notesPart) : undefined;
      if (!notesPart) continue;
      if (!entry) {
        out.unread++;
        continue;
      }
      const text = await notesText(path, entry);
      if (text) out.bySlide.set(i + 1, text);
    } catch {
      out.unread++;
    }
  }
  return out;
}

/** The directory a part lies in, with its slash. */
const dirOf = (part: string) => part.slice(0, part.lastIndexOf("/") + 1);

/** A relation's target as a part name: from the root ("/ppt/…") or relative to the part's folder ("../…"). */
function resolvePart(base: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const out = base.split("/").filter(Boolean);
  for (const seg of target.split("/")) {
    if (seg === "..") out.pop();
    else if (seg && seg !== ".") out.push(seg);
  }
  return out.join("/");
}

/** Reads a part through the XML reader. */
async function readXml(path: string, entry: ZipEntry, handler: ConstructorParameters<typeof XmlStream>[0]) {
  const xml = new XmlStream(handler);
  for await (const piece of entryText(path, entry, NOTES_PART_BYTES)) xml.write(piece as string);
  xml.end();
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** A part's relations: id, type and target part (external links aside). */
async function relations(path: string, entry: ZipEntry, base: string) {
  const out: { id: string; type: string; target: string }[] = [];
  await readXml(path, entry, {
    open(name, attrs) {
      if (local(name) !== "Relationship" || attrs.TargetMode === "External" || !attrs.Target) return;
      out.push({ id: attrs.Id ?? "", type: attrs.Type ?? "", target: resolvePart(base, attrs.Target) });
    },
    close() {},
    text() {},
  });
  return out;
}

/**
 * The slides as the presentation lists them; where its list can't be followed, the slide parts by
 * their number (as a presentation without reordering has them).
 */
async function slideOrder(path: string, parts: Map<string, ZipEntry>): Promise<string[]> {
  const byNumber = [...parts.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
  const presentation = parts.get("ppt/presentation.xml");
  const rels = parts.get("ppt/_rels/presentation.xml.rels");
  if (!presentation || !rels) return byNumber;
  const ids: string[] = [];
  await readXml(path, presentation, {
    open(name, attrs) {
      if (local(name) !== "sldId") return;
      const id = Object.entries(attrs).find(([k]) => k === "r:id" || k.endsWith(":id"))?.[1];
      if (id) ids.push(id);
    },
    close() {},
    text() {},
  });
  const targets = new Map((await relations(path, rels, "ppt/")).map((r) => [r.id, r.target]));
  const ordered = ids.map((id) => targets.get(id)).filter((t): t is string => Boolean(t && parts.has(t)));
  return ordered.length ? ordered : byNumber;
}

/** Placeholders of a notes page that aren't the notes: the slide's picture, its number, header, footer, date. */
const NOT_NOTES = new Set(["sldImg", "sldNum", "hdr", "ftr", "dt"]);

/** The text of a notes page's notes: its paragraphs, each on a line. */
async function notesText(path: string, entry: ZipEntry): Promise<string> {
  const shapes: { kind: string | null; text: string }[] = [];
  let shape: { kind: string | null; text: string } | null = null;
  let inText = false;
  await readXml(path, entry, {
    open(name, attrs, selfClosing) {
      const n = local(name);
      if (n === "sp" && !selfClosing) shape = { kind: null, text: "" };
      else if (n === "ph" && shape) shape.kind = attrs.type ?? "body";
      else if (n === "t" && shape && !selfClosing) inText = true;
      else if (n === "br" && shape) shape.text += "\n";
    },
    close(name) {
      const n = local(name);
      if (n === "t") inText = false;
      else if (n === "p" && shape) shape.text += "\n";
      else if (n === "sp" && shape) {
        shapes.push(shape);
        shape = null;
      }
    },
    text(t) {
      if (inText && shape && shape.text.length < NOTES_CHARS) shape.text += t;
    },
  });
  const body = shapes.filter((s) => s.kind === "body");
  const notes = (body.length ? body : shapes.filter((s) => !s.kind || !NOT_NOTES.has(s.kind)))
    .map((s) =>
      s.text
        .replace(/[ \t]+/g, " ")
        .replace(/\n{2,}/g, "\n")
        .trim(),
    )
    .filter(Boolean);
  return notes.join("\n").slice(0, NOTES_CHARS);
}

/** A slide's notes as Markdown, after its content. */
export const notesMarkdown = (slide: number, text: string) =>
  `**Speaker notes (slide ${slide}):**\n\n${text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n\n")}`;

/**
 * Docling's Markdown of a whole file with its places, and the gaps its count shows. `failed`: pages
 * Docling's errors named (ADR 0529); `notes`: a presentation's speaker notes, read by the platform.
 */
export function placed(
  markdown: string,
  count: Counted | null,
  gaps: KnowledgeReadGap[],
  extra: { failed?: number[]; notes?: SlideNotes | null } = {},
): { markdown: string; gaps: KnowledgeReadGap[] } {
  if (!count) return { markdown, gaps };
  const notes = extra.notes ?? null;
  const after = notes ? new Map([...notes.bySlide].map(([n, text]) => [n, notesMarkdown(n, text)])) : undefined;
  const paged = markPages(markdown, {
    first: 1,
    count: count.count,
    unit: count.unit,
    failed: extra.failed,
    after,
  });
  const out = [...gaps];
  if (count.unit === "page") {
    if (count.count === null) addGap(out, "pages_unknown", 0);
    addGap(out, "pages_without_text", paged.withoutText);
  }
  // Notes the platform couldn't read; all of them when the presentation's parts couldn't be read.
  addGap(out, "notes_unread", notes ? notes.unread : count.notes);
  return { markdown: paged.markdown, gaps: out };
}
