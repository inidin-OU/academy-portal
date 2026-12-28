/** Writes a course lesson from the organisation's knowledge passages, with its quiz questions. */

import { z } from "zod";
import {
  codeBesideQuestion,
  QuizContent,
  textLocale,
  type KnowledgeSearchHit,
  type Locale,
  type QuizQuestion,
  type TextLocale,
} from "@academy/contracts";
import type { AiGateway } from "../ai/gateway.js";
import { COURSE_LESSON_SYSTEM } from "../ai/prompts.js";
import { InvalidOutputError, type Source } from "../ai/provider.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql } from "../db/client.js";
import type { EmbeddingsResolver } from "../integrations/embeddings.js";
import { embedQuery, firstPassages, searchKnowledge } from "./search.js";
import type { KnowledgeViewer } from "./access.js";
import type { VectorStore } from "./vectors.js";

/** Passages a lesson is written from. */
const PASSAGES = 12;

const SOURCES_HEADING: Record<TextLocale, string> = {
  en: "Sources",
  de: "Quellen",
  fr: "Sources",
  es: "Fuentes",
  it: "Fonti",
  et: "Allikad",
};

/** The AI's answer for one lesson: its body and quiz questions. */
export const CourseLesson = z.object({
  body: z.string().max(40_000),
  questions: z
    .array(
      z.object({
        prompt: z.string(),
        options: z.array(z.string()),
        correctOptionIndexes: z.array(z.number().int()),
        explanation: z.string(),
      }),
    )
    .max(8),
});

/** What a lesson is to be about, for whom, and from which documents. */
export interface LessonBrief {
  courseTitle: string;
  title: string;
  objective: string;
  audience: string;
  level: string;
  language: Locale;
  /** Quiz questions to write with it (0: none). */
  questions: number;
  /** The documents the lesson stands on. */
  documentIds: string[];
  /** Whose permissions limit the passages (ADR 0020): the trainer who asked. */
  viewer?: KnowledgeViewer;
}

/** A written lesson: its body, quiz questions and the passages it stands on. */
export interface WrittenLesson {
  body: string;
  questions: QuizQuestion[];
  sources: { documentId: string; title: string; chunkIds: string[] }[];
}

/** What the lesson writer needs: the database, keys, the AI gateway and the vectors. */
export interface LessonWriterDeps {
  sql: Sql;
  keyring: Keyring;
  gateway: AiGateway;
  vectors: VectorStore;
  embeddings: EmbeddingsResolver;
}

const plainTitle = (s: string) => s.replace(/[[\]]/g, (c) => (c === "[" ? "(" : ")"));

/**
 * Writes one lesson from the passages found for its objective in its documents (ADR 0017): every
 * statement cited [n], invalid citations removed, a sources list at the end. A lesson without a
 * single citation is asked for once more; null when the material doesn't carry it. Used by the
 * course generator and to revise a lesson whose sources changed (ADR 0019).
 */
export async function writeLesson(
  deps: LessonWriterDeps,
  tenantId: string,
  userId: string | null,
  brief: LessonBrief,
): Promise<WrittenLesson | null> {
  const { sql, keyring, gateway } = deps;
  const query = `${brief.title}. ${brief.objective}`;
  const vector = await embedQuery(deps, tenantId, userId, query);
  const hits: KnowledgeSearchHit[] = await withTenant(sql, { tenantId }, async (tx) => {
    const found = await searchKnowledge(tx, keyring, tenantId, {
      query,
      limit: PASSAGES,
      documentIds: brief.documentIds,
      vector,
      viewer: brief.viewer,
    });
    return found.length
      ? found
      : firstPassages(tx, keyring, tenantId, {
          documentIds: brief.documentIds,
          limit: PASSAGES,
          viewer: brief.viewer,
        });
  });
  if (!hits.length) return null;
  const sources: Source[] = hits.map((h) => ({
    title: h.heading ? `${h.title} — ${h.heading}` : h.title,
    uri: `knowledge:${h.documentId}#${h.chunkId}`,
    text: h.text,
  }));
  const prompt = [
    `Course: ${brief.courseTitle}`,
    `Lesson: ${brief.title}`,
    `Learning objective: ${brief.objective}`,
    `Audience: ${brief.audience || "staff of the organisation"}`,
    `Level: ${brief.level}`,
    `Language: ${brief.language}`,
    brief.questions ? `Questions: write exactly ${brief.questions} questions` : "Questions: none",
  ].join("\n");

  for (let attempt = 0; attempt < 2; attempt++) {
    let out: z.infer<typeof CourseLesson>;
    try {
      // Without a language model (disconnected meanwhile), this fails with that reason.
      const provider = await gateway.providerFor(tenantId, "chat.course");
      await gateway.admitTenant(tenantId);
      const started = Date.now();
      const result = await provider.generateJson({
        feature: "course_lesson",
        system: COURSE_LESSON_SYSTEM,
        prompt: attempt ? `${prompt}\n\nEvery statement needs its source as [n].` : prompt,
        sources,
        schema: CourseLesson,
      });
      await gateway.record({
        tenantId,
        userId,
        feature: "course_lesson",
        provider: provider.name,
        model: result.model,
        usage: result.usage,
        latencyMs: Date.now() - started,
        stopReason: result.stopReason,
        servedBy: result.servedBy,
      });
      out = result.value;
    } catch (err) {
      if (err instanceof InvalidOutputError) continue;
      throw err;
    }
    const cited = new Set<number>();
    const body = out.body
      .replace(/\[(\d+)\]/g, (m, n: string) => {
        const i = Number(n);
        if (i < 1 || i > hits.length) return "";
        cited.add(i);
        return m;
      })
      .trim();
    if (!cited.size) continue;
    const numbers = [...cited].sort((a, b) => a - b);
    const list = numbers.map((n) => {
      const h = hits[n - 1]!;
      const title = plainTitle(h.title) + (h.heading ? ` — ${plainTitle(h.heading)}` : "");
      return `${n}. ${h.link && /^https?:\/\//.test(h.link) ? `[${title}](${h.link})` : title}`;
    });
    const byDocument = new Map<string, WrittenLesson["sources"][number]>();
    for (const n of numbers) {
      const h = hits[n - 1]!;
      const entry = byDocument.get(h.documentId) ?? { documentId: h.documentId, title: h.title, chunkIds: [] };
      entry.chunkIds.push(h.chunkId);
      byDocument.set(h.documentId, entry);
    }
    return {
      body: `${body}\n\n## ${SOURCES_HEADING[textLocale(brief.language)]}\n\n${list.join("\n")}\n`,
      questions: normaliseQuestions(out.questions.slice(0, brief.questions)),
      sources: [...byDocument.values()],
    };
  }
  return null;
}

/** The model's questions as quiz questions; malformed ones are dropped. */
function normaliseQuestions(raw: z.infer<typeof CourseLesson>["questions"]): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  for (const [i, q] of raw.entries()) {
    const options = q.options
      .slice(0, 8)
      .map((text, j) => ({ id: String.fromCharCode(97 + j), text: text.slice(0, 500) }));
    // Code in the question's words is shown beside it, highlighted (ADR 0599).
    const written = codeBesideQuestion(q.prompt);
    const candidate = {
      id: `q${i + 1}`,
      prompt: written.prompt.slice(0, 1000),
      ...(written.media ? { media: written.media } : {}),
      options,
      correctOptionIds: [...new Set(q.correctOptionIndexes.filter((x) => x >= 0 && x < options.length))].map(
        (x) => options[x]!.id,
      ),
      explanation: q.explanation.slice(0, 2000),
    };
    const ok = QuizContent.safeParse({ questions: [candidate] });
    if (ok.success) out.push(ok.data.questions[0]!);
  }
  return out;
}
