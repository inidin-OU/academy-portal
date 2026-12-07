/**
 * A factory course as files to keep (ADR 0159, concept 4.1): the script, the slides with their spoken
 * text, the checks with and without solutions, the flashcards for Anki, and everything as Markdown.
 * Every export carries the course's sources and their licences, which stand under each lesson.
 */

import { pdf, type Flow } from "./pdf-flow.js";
import { textLocale, type CanvasDeck, type DiagramDoc, type Locale, type TextLocale } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { ObjectStore } from "../storage/store.js";
import { zip } from "../interop/zip.js";

/** The files a course can be exported as. */
export const exportFormats = [
  "script.pdf",
  "slides.pdf",
  "quizzes.pdf",
  "solutions.pdf",
  "cards.tsv",
  "archive.zip",
] as const;
/** One of the export files. */
export type ExportFormat = (typeof exportFormats)[number];

type Item =
  | { kind: "reading"; title: string; body: string }
  | { kind: "slides"; title: string; deck: CanvasDeck }
  | { kind: "diagram"; title: string; doc: DiagramDoc }
  | {
      kind: "quiz";
      title: string;
      questions: { prompt: string; options: string[]; correct: number[]; explanation: string }[];
    };

/** A course as the exports read it: its modules, lessons, checks and cards. */
export interface ExportCourse {
  id: string;
  /** Its organisation: the pictures its lessons show lie under it (ADR 0562). */
  tenantId?: string;
  /** The course's own lesson pictures its lessons show, by address (exportPictures); others stay their description. */
  pictures?: ReadonlyMap<string, Uint8Array>;
  title: string;
  summary: string;
  language: Locale;
  modules: { title: string; items: Item[] }[];
  cards: { front: string; back: string }[];
}

const WORDS: Record<
  TextLocale,
  {
    script: string;
    slides: string;
    quizzes: string;
    solutions: string;
    answer: string;
    explanation: string;
    glossary: string;
    notes: string;
    made: string;
  }
> = {
  en: {
    script: "Course script",
    slides: "Slides",
    quizzes: "Knowledge checks and exam",
    solutions: "with solutions",
    answer: "Correct",
    explanation: "Explanation",
    glossary: "Glossary",
    notes: "Spoken text",
    made: "Made by AI from checked claims; sources and licences under each lesson.",
  },
  de: {
    script: "Kursskript",
    slides: "Folien",
    quizzes: "Wissenschecks und Prüfung",
    solutions: "mit Lösungen",
    answer: "Richtig",
    explanation: "Erklärung",
    glossary: "Glossar",
    notes: "Sprechertext",
    made: "Von KI aus geprüften Aussagen erstellt; Quellen und Lizenzen unter jeder Lektion.",
  },
  fr: {
    script: "Support de cours",
    slides: "Diapositives",
    quizzes: "Tests de connaissances et examen",
    solutions: "avec solutions",
    answer: "Correct",
    explanation: "Explication",
    glossary: "Glossaire",
    notes: "Texte parlé",
    made: "Créé par IA à partir d’affirmations vérifiées ; sources et licences sous chaque leçon.",
  },
  es: {
    script: "Guion del curso",
    slides: "Diapositivas",
    quizzes: "Comprobaciones y examen",
    solutions: "con soluciones",
    answer: "Correcta",
    explanation: "Explicación",
    glossary: "Glosario",
    notes: "Texto hablado",
    made: "Creado por IA a partir de afirmaciones comprobadas; fuentes y licencias bajo cada lección.",
  },
  it: {
    script: "Dispensa del corso",
    slides: "Diapositive",
    quizzes: "Verifiche ed esame",
    solutions: "con soluzioni",
    answer: "Corretta",
    explanation: "Spiegazione",
    glossary: "Glossario",
    notes: "Testo parlato",
    made: "Creato dall’IA da affermazioni verificate; fonti e licenze sotto ogni lezione.",
  },
  et: {
    script: "Kursuse õppematerjal",
    slides: "Slaidid",
    quizzes: "Testid ja eksam",
    solutions: "koos lahendustega",
    answer: "Õige",
    explanation: "Selgitus",
    glossary: "Sõnastik",
    notes: "Kõnetekst",
    made: "Loodud AI abil kontrollitud väidete põhjal; allikad ja litsentsid on iga õppetunni all.",
  },
};

/** The course as the exports read it: its modules' items in order, and its flashcards. */
export async function loadExportCourse(sql: Sql, courseId: string): Promise<ExportCourse | null> {
  const [course] = await sql<{ title: string; summary: string; language: string | null; tenantId: string }[]>`
    select c.title, c.summary, c.tenant_id, (select t.language from kit_jobs j join kit_topics t on t.id = j.topic_id where j.course_id = c.id limit 1) as language
    from courses c where c.id = ${courseId}
  `;
  if (!course) return null;
  const modules = await sql<
    { id: string; title: string }[]
  >`select id, title from course_modules where course_id = ${courseId} and trashed_at is null order by position`;
  const objects = await sql<{ moduleId: string; type: string; title: string; content: Record<string, unknown> }[]>`
    select lo.module_id, lo.type, lo.title, lo.content from learning_objects lo join course_modules m on m.id = lo.module_id
    where m.course_id = ${courseId} and lo.trashed_at is null and m.trashed_at is null order by m.position, lo.position
  `;
  const deckIds = objects.flatMap((o) =>
    o.type === "presentation" && typeof o.content.presentationId === "string" ? [o.content.presentationId] : [],
  );
  const diagramIds = objects.flatMap((o) =>
    o.type === "diagram" && typeof o.content.diagramId === "string" ? [o.content.diagramId] : [],
  );
  const decks = new Map(
    (
      await sql<
        { id: string; deck: CanvasDeck }[]
      >`select id, deck from presentations where id = any(${deckIds}::uuid[])`
    ).map((d) => [d.id, d.deck]),
  );
  const docs = new Map(
    (
      await sql<{ id: string; doc: DiagramDoc }[]>`select id, doc from diagrams where id = any(${diagramIds}::uuid[])`
    ).map((d) => [d.id, d.doc]),
  );
  const cards = await sql<
    { front: string; back: string }[]
  >`select front, back from course_flashcards where course_id = ${courseId} order by learning_object_id, position`;
  const item = (o: (typeof objects)[number]): Item | null => {
    if (o.type === "reading") return { kind: "reading", title: o.title, body: String(o.content.body ?? "") };
    if (o.type === "presentation") {
      const deck = decks.get(String(o.content.presentationId));
      return deck ? { kind: "slides", title: o.title, deck } : null;
    }
    if (o.type === "diagram") {
      const doc = docs.get(String(o.content.diagramId));
      return doc ? { kind: "diagram", title: o.title, doc } : null;
    }
    if (o.type === "quiz") {
      const qs = (o.content.questions ?? []) as {
        prompt: string;
        options: { id: string; text: string }[];
        correctOptionIds: string[];
        explanation?: string;
      }[];
      return {
        kind: "quiz",
        title: o.title,
        questions: qs.map((q) => ({
          prompt: q.prompt,
          options: q.options.map((x) => x.text),
          correct: q.options.map((x, i) => (q.correctOptionIds.includes(x.id) ? i : -1)).filter((i) => i >= 0),
          explanation: q.explanation ?? "",
        })),
      };
    }
    return null;
  };
  const language = textLocale(course.language);
  return {
    id: courseId,
    tenantId: course.tenantId,
    title: course.title,
    summary: course.summary,
    language,
    modules: modules.map((m) => ({
      title: m.title,
      items: objects
        .filter((o) => o.moduleId === m.id)
        .map(item)
        .filter((x): x is Item => x !== null),
    })),
    cards,
  };
}

/** At most this many pictures go into one PDF; the others stay their description. */
const MAX_PDF_PICTURES = 60;

/**
 * The course's own lesson pictures its reading lessons show (`/v1/lesson-pictures/<its organisation>/<it>/…`), read
 * from the store for the PDF (ADR 0562). A picture of another course stays its description: the PDF is the course's.
 */
export async function exportPictures(files: ObjectStore, c: ExportCourse): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  if (!c.tenantId) return out;
  const own = new RegExp(String.raw`/v1/lesson-pictures/${c.tenantId}/${c.id}/[A-Za-z0-9_-]{16}\.(?:png|jpg)`, "g");
  const urls = new Set(
    c.modules.flatMap((m) => m.items.flatMap((it) => (it.kind === "reading" ? (it.body.match(own) ?? []) : []))),
  );
  for (const url of [...urls].slice(0, MAX_PDF_PICTURES)) {
    const stream = await files.get(url.slice("/v1/".length));
    if (!stream) continue;
    const parts: Buffer[] = [];
    for await (const chunk of stream) parts.push(chunk as Buffer);
    out.set(url, Buffer.concat(parts));
  }
  return out;
}

// ── PDF ──

/** The script: title, summary, every lesson with its sources, the diagrams as outlines, and the glossary of the flashcards. */
export async function scriptPdf(c: ExportCourse, files?: ObjectStore): Promise<Uint8Array> {
  const w = WORDS[textLocale(c.language)];
  // The course's own lesson pictures (ADR 0562), read from the store when it is given.
  const pictures = files ? await exportPictures(files, c) : (c.pictures ?? new Map<string, Uint8Array>());
  return pdf(
    (flow) => {
      flow.text(c.title, { bold: true, size: 20, gap: 6 });
      flow.text(w.script, { size: 11, color: [0.39, 0.45, 0.55] });
      flow.space(6);
      flow.markdown(c.summary);
      flow.text(w.made, { size: 9, color: [0.39, 0.45, 0.55] });
      for (const m of c.modules) {
        flow.newPage();
        flow.text(m.title, { bold: true, size: 16, gap: 8 });
        for (const it of m.items) {
          if (it.kind === "reading") {
            flow.space(6);
            flow.text(it.title, { bold: true, size: 13.5, gap: 4 });
            flow.markdown(it.body);
          } else if (it.kind === "diagram") {
            flow.space(6);
            flow.text(it.title, { bold: true, size: 12, gap: 3 });
            const label = new Map(it.doc.nodes.map((n) => [n.id, n.label]));
            for (const e of it.doc.edges)
              flow.text(
                `• ${label.get(e.source) ?? ""} → ${label.get(e.target) ?? ""}${e.label ? ` (${e.label})` : ""}`,
                { indent: 12 },
              );
          }
        }
      }
      if (c.cards.length) {
        flow.newPage();
        flow.text(w.glossary, { bold: true, size: 16, gap: 8 });
        for (const card of c.cards) {
          flow.text(card.front, { bold: true });
          flow.text(card.back, { indent: 12, gap: 6 });
        }
      }
    },
    false,
    pictures,
  );
}

/** A slide deck of a course, as the exports read it. */
type SlidesItem = Extract<Item, { kind: "slides" }>;
/** The words of the exports in one language. */
type Words = (typeof WORDS)[TextLocale];

/** One deck's slides, a page each: the title, the text on it, and its spoken text. */
function slidePages(flow: Flow, it: SlidesItem, w: Words): void {
  const frames = new Map(it.deck.items.filter((x) => x.type === "frame").map((x) => [x.id, x]));
  for (const id of it.deck.path) {
    const frame = frames.get(id);
    if (!frame || frame.type !== "frame") continue;
    flow.newPage();
    flow.text(frame.title || it.title, { bold: true, size: 22, gap: 10 });
    for (const t of it.deck.items) {
      if (t.type !== "text" || t.parent !== id) continue;
      if (t.text.trim() === frame.title.trim()) continue;
      for (const line of t.text.split("\n").filter((l) => l.trim())) flow.text(line, { size: 15, gap: 4 });
    }
    if (frame.notes.trim()) {
      flow.space(10);
      flow.text(`${w.notes}:`, { bold: true, size: 10, color: [0.39, 0.45, 0.55] });
      flow.text(frame.notes, { size: 10, color: [0.2, 0.25, 0.33] });
    }
  }
}

/** One deck's slides as Markdown lines, added to `slides`: each title, its text as a list, its spoken text. */
function slidesMarkdown(slides: string[], it: SlidesItem, w: Words): void {
  const frames = new Map(it.deck.items.filter((x) => x.type === "frame").map((x) => [x.id, x]));
  for (const id of it.deck.path) {
    const frame = frames.get(id);
    if (!frame || frame.type !== "frame") continue;
    slides.push("", `## ${frame.title}`);
    for (const t of it.deck.items)
      if (t.type === "text" && t.parent === id && t.text.trim() !== frame.title.trim())
        slides.push(
          t.text
            .split("\n")
            .map((l) => `- ${l}`)
            .join("\n"),
        );
    if (frame.notes.trim()) slides.push("", `> ${w.notes}: ${frame.notes}`);
  }
}

/** The slides, one page each (landscape): the title, the text on it, and its spoken text. */
export function slidesPdf(c: ExportCourse): Promise<Uint8Array> {
  const w = WORDS[textLocale(c.language)];
  return pdf((flow) => {
    flow.text(c.title, { bold: true, size: 24, gap: 6 });
    flow.text(w.slides, { size: 12, color: [0.39, 0.45, 0.55] });
    for (const m of c.modules) {
      for (const it of m.items) {
        if (it.kind !== "slides") continue;
        slidePages(flow, it, w);
      }
    }
  }, true);
}

/** The knowledge checks and the exam, with the correct options and their explanations or without. */
export function quizzesPdf(c: ExportCourse, solutions: boolean): Promise<Uint8Array> {
  const w = WORDS[textLocale(c.language)];
  return pdf((flow) => {
    flow.text(c.title, { bold: true, size: 20, gap: 6 });
    flow.text(solutions ? `${w.quizzes} (${w.solutions})` : w.quizzes, { size: 11, color: [0.39, 0.45, 0.55] });
    for (const m of c.modules) {
      for (const it of m.items) {
        if (it.kind !== "quiz") continue;
        flow.space(10);
        flow.text(it.title, { bold: true, size: 14, gap: 6 });
        it.questions.forEach((q, i) => {
          flow.text(`${i + 1}. ${q.prompt}`, { bold: true, gap: 2 });
          q.options.forEach((o, j) =>
            flow.text(`${solutions && q.correct.includes(j) ? "✓" : "☐"} ${o}`, { indent: 14, gap: 1 }),
          );
          if (solutions && q.explanation)
            flow.text(`${w.explanation}: ${q.explanation}`, { indent: 14, size: 9.5, color: [0.2, 0.25, 0.33] });
          flow.space(6);
        });
      }
    }
  });
}

/** The flashcards for Anki: front and back, tab-separated, one card per line. */
export function cardsTsv(c: ExportCourse): string {
  const cell = (s: string) => s.replace(/[\t\r\n]+/g, " ").trim();
  return `${c.cards.map((card) => `${cell(card.front)}\t${cell(card.back)}`).join("\n")}\n`;
}

/** Everything as Markdown in a ZIP: the course, the slides with their spoken text, the checks with solutions, and the cards. */
export function markdownArchive(c: ExportCourse): Buffer {
  const w = WORDS[textLocale(c.language)];
  const course = [`# ${c.title}`, "", c.summary, "", `_${w.made}_`];
  const slides = [`# ${c.title} – ${w.slides}`];
  const quizzes = [`# ${c.title} – ${w.quizzes} (${w.solutions})`];
  for (const m of c.modules) {
    course.push("", `## ${m.title}`);
    for (const it of m.items) {
      if (it.kind === "reading") course.push("", `### ${it.title}`, "", it.body.replace(/^## /gm, "#### "));
      if (it.kind === "slides") slidesMarkdown(slides, it, w);
      if (it.kind === "quiz") {
        quizzes.push("", `## ${it.title}`);
        it.questions.forEach((q, i) => {
          quizzes.push(
            "",
            `${i + 1}. ${q.prompt}`,
            ...q.options.map((o, j) => `   - [${q.correct.includes(j) ? "x" : " "}] ${o}`),
          );
          if (q.explanation) quizzes.push(`   ${w.explanation}: ${q.explanation}`);
        });
      }
    }
  }
  return zip([
    { name: "course.md", data: `${course.join("\n")}\n` },
    { name: "slides.md", data: `${slides.join("\n")}\n` },
    { name: "quizzes.md", data: `${quizzes.join("\n")}\n` },
    { name: "cards.tsv", data: cardsTsv(c) },
  ]);
}

/** A file name from the course's title. */
export const fileStem = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60)
    .toLowerCase() || "course";
