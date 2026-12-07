import type { LearningObjectType, QuizQuestion } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { translateCached, translateMarkdown, type DeepL, type TranslateOptions } from "./deepl.js";

type Options = Omit<TranslateOptions, "xml">;

/** Lesson types whose text can be translated (the others only point to media or packages). */
export const translatableTypes: readonly LearningObjectType[] = ["reading", "quiz", "lab", "video"];

/** Quiz questions with their prompts, options and explanations translated; ids and answers unchanged. */
async function translateQuestions(
  tx: Tx,
  tenantId: string,
  deepl: DeepL,
  questions: QuizQuestion[],
  opts: Options,
): Promise<QuizQuestion[]> {
  const texts = questions.flatMap((q) => [q.prompt, q.explanation, ...q.options.map((o) => o.text)]);
  const out = await translateCached(tx, tenantId, deepl, texts, opts);
  let i = 0;
  return questions.map((q) => {
    const prompt = out[i++]!;
    const explanation = out[i++]!;
    // DeepL may lengthen a text: keep within the limits the quiz schema allows.
    return {
      ...q,
      prompt: prompt.slice(0, 1000),
      explanation: explanation.slice(0, 2000),
      options: q.options.map((o) => ({ ...o, text: out[i++]!.slice(0, 500) })),
    };
  });
}

/**
 * A lesson's title and content in another language: reading text and lab instructions as Markdown,
 * quiz and in-video questions as plain text. Code, tests, media and answer keys stay as they are.
 */
export async function translateLesson(
  tx: Tx,
  tenantId: string,
  deepl: DeepL,
  lesson: { type: LearningObjectType; title: string; content: Record<string, unknown> },
  opts: Options,
): Promise<{ title: string; content: Record<string, unknown> }> {
  const [title] = await translateCached(tx, tenantId, deepl, [lesson.title], { ...opts, context: undefined });
  const c = lesson.content;
  let content = c;
  if (lesson.type === "reading" && typeof c.body === "string" && c.body.trim()) {
    content = { ...c, body: (await translateMarkdown(tx, tenantId, deepl, c.body, opts)).slice(0, 100_000) };
  } else if (lesson.type === "lab" && typeof c.instructions === "string" && c.instructions.trim()) {
    content = {
      ...c,
      instructions: (await translateMarkdown(tx, tenantId, deepl, c.instructions, opts)).slice(0, 20_000),
    };
  } else if (lesson.type === "quiz" && Array.isArray(c.questions)) {
    content = { ...c, questions: await translateQuestions(tx, tenantId, deepl, c.questions as QuizQuestion[], opts) };
  } else if (lesson.type === "video" && Array.isArray(c.checkpoints) && c.checkpoints.length) {
    const checkpoints = c.checkpoints as { question: QuizQuestion }[];
    const questions = await translateQuestions(
      tx,
      tenantId,
      deepl,
      checkpoints.map((cp) => cp.question),
      opts,
    );
    content = { ...c, checkpoints: checkpoints.map((cp, i) => ({ ...cp, question: questions[i] })) };
  }
  return { title: title!.slice(0, 200), content };
}
