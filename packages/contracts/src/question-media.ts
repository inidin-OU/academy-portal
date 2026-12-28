// What a quiz question shows besides its words (ADR 0594): a picture of the course's lesson pictures, a code example
// or one of the organisation's diagrams; and the picture an answer may have, so answers can be picture tiles.
import { z } from "zod";
import { LESSON_PICTURE_PATH } from "./lesson-pictures";

/** A lesson picture with its description (empty: only decoration), as a question or an answer shows it. */
export const QuestionPicture = z.object({
  url: z.string().regex(LESSON_PICTURE_PATH),
  alt: z.string().trim().max(250).default(""),
});
/** A question's or an answer's picture. */
export type QuestionPicture = z.infer<typeof QuestionPicture>;

/** What a question shows above its words: a picture, a code example (language as written after ```) or a diagram. */
export const QuestionMedia = z.discriminatedUnion("kind", [
  QuestionPicture.extend({ kind: z.literal("picture") }),
  z.object({
    kind: z.literal("code"),
    language: z.string().trim().max(24).default(""),
    code: z.string().min(1).max(4000),
  }),
  z.object({ kind: z.literal("diagram"), diagramId: z.uuid() }),
]);
/** A question's picture, code example or diagram. */
export type QuestionMedia = z.infer<typeof QuestionMedia>;

/** A fenced code block: its fence, the language after it, the code, and the same fence closing it. */
const FENCED = /(`{3,}|~{3,})[ \t]*([\w#+.-]*)[^\n]*\n([\s\S]*?)\n\1[ \t]*(?:\n|$)/;

/**
 * A written question with a code block in its words, as the course factory and the AI write them (ADR 0599): the
 * code goes beside the question, highlighted, and the words keep the rest. A question without a code block, or with
 * nothing but code, stays as it is.
 */
export function codeBesideQuestion(prompt: string): { prompt: string; media?: QuestionMedia } {
  const found = FENCED.exec(prompt);
  const code = found?.[3]?.replace(/\s+$/, "") ?? "";
  const rest = found ? (prompt.slice(0, found.index) + prompt.slice(found.index + found[0].length)).trim() : "";
  if (!found || !code.trim() || !rest) return { prompt };
  return {
    prompt: rest.replace(/\n{3,}/g, "\n\n"),
    media: { kind: "code", language: (found[2] ?? "").slice(0, 24), code: code.slice(0, 4000) },
  };
}
