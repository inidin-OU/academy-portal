/** Quiz question schemas, learner-safe views and scoring for written and spoken answers. */
import { z } from "zod";
import { QuestionMedia, QuestionPicture } from "./question-media";

/**
 * Kinds of questions (ADR 0050). Questions without a kind are multiple choice. All kinds keep
 * `options`/`correctOptionIds` where they have options, so tools that read questions keep working.
 * - choice, truefalse: the set of correct options;
 * - order: `correctOptionIds` is the right order of all options;
 * - match: each option (left) has its `match` (right);
 * - number: `number` with a tolerance; text: `accepted` answers (case and spacing ignored).
 *
 * Spoken questions for language courses (ADR 0204), each in a `language`:
 * - listen: `say` is heard (never shown), then options as in a choice question;
 * - dictation: `say` is heard and typed; graded like a text question against it;
 * - repeat: `say` is shown and heard, the learner says it and gets pronunciation feedback;
 * - speak: the prompt is a speaking task, answered aloud, with feedback on the answer;
 * - roleplay: a conversation with the AI in a role (`roleplay`), with feedback afterwards.
 * repeat, speak and roleplay are practice: feedback, never part of the score (ADR 0202).
 */
export const questionTypes = [
  "choice",
  "truefalse",
  "order",
  "match",
  "number",
  "text",
  "listen",
  "dictation",
  "repeat",
  "speak",
  "roleplay",
] as const;

/** Validates the supported question formats in authored quiz content. */
export const QuestionType = z.enum(questionTypes);

/** A supported format for written or spoken quiz questions. */
export type QuestionType = z.infer<typeof QuestionType>;

/** Spoken question types: they need a language. */
export const spokenQuestionTypes: readonly QuestionType[] = ["listen", "dictation", "repeat", "speak", "roleplay"];

/** Practice: feedback for the learner, not counted in a quiz's score. */
export const practiceQuestionTypes: readonly QuestionType[] = ["repeat", "speak", "roleplay"];

/** Indicates whether the item provides practice feedback without affecting the score. */
export const isPracticeQuestion = (q: { type?: QuestionType }) => practiceQuestionTypes.includes(q.type ?? "choice");

/** The card of a role play: where it happens, who the AI is, what the learner wants, useful phrases. */
export const RoleplayCard = z.object({
  scenario: z.string().trim().min(1).max(500),
  aiRole: z.string().trim().min(1).max(200),
  goal: z.string().trim().min(1).max(300),
  phrases: z.array(z.string().trim().min(1).max(200)).max(12).default([]),
});

/** The situation, goal and optional phrase prompts for a role play. */
export type RoleplayCard = z.infer<typeof RoleplayCard>;

/** A language: `en` or `en-GB`. */
export const SpokenLanguage = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/);

/** A question. `correctOptionIds`, `match`, `number`, `accepted` and `explanation` never reach learners before they answer. */
export const QuizQuestion = z
  .object({
    id: z.string().min(1).max(64),
    type: QuestionType.optional(),
    /** The question's words; **bold**, *italic* and `code` are shown as such (ADR 0594). */
    prompt: z.string().min(1).max(1000),
    /** A picture, code example or diagram shown with the question (ADR 0594). */
    media: QuestionMedia.optional(),
    options: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          text: z.string().min(1).max(500),
          match: z.string().min(1).max(500).optional(),
          /** An answer's picture: the answers are then shown as picture tiles (ADR 0594). */
          picture: QuestionPicture.optional(),
        }),
      )
      .max(8),
    correctOptionIds: z.array(z.string()),
    number: z.object({ value: z.number(), tolerance: z.number().min(0).default(0) }).optional(),
    accepted: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    explanation: z.string().max(2000).default(""),
    /** Spoken questions: their language, what is heard or said, and a role play's card. */
    language: SpokenLanguage.optional(),
    say: z.string().trim().min(1).max(1000).optional(),
    roleplay: RoleplayCard.optional(),
  })
  .superRefine((q, ctx) => {
    const ids = new Set(q.options.map((o) => o.id));
    if (ids.size !== q.options.length)
      ctx.addIssue({ code: "custom", message: "option ids must be unique", path: ["options"] });
    if (!q.correctOptionIds.every((id) => ids.has(id)))
      ctx.addIssue({
        code: "custom",
        message: "correctOptionIds must reference existing options",
        path: ["correctOptionIds"],
      });
  })
  .superRefine((q, ctx) => {
    const type = q.type ?? "choice";
    if (spokenQuestionTypes.includes(type) && !q.language)
      ctx.addIssue({ code: "custom", message: "a spoken question needs its language", path: ["language"] });
    if ((type === "listen" || type === "dictation" || type === "repeat") && !q.say)
      ctx.addIssue({ code: "custom", message: "say what is heard or said", path: ["say"] });
    if (type === "roleplay" && !q.roleplay)
      ctx.addIssue({ code: "custom", message: "a role play needs its card", path: ["roleplay"] });
  })
  .superRefine((q, ctx) => {
    const type = q.type ?? "choice";
    if (type === "number") {
      if (!q.number) ctx.addIssue({ code: "custom", message: "a number question needs its value", path: ["number"] });
      return;
    }
    if (type === "text") {
      if (!q.accepted?.length)
        ctx.addIssue({ code: "custom", message: "a text question needs accepted answers", path: ["accepted"] });
      return;
    }
  })
  .superRefine((q, ctx) => {
    const type = q.type ?? "choice";
    if (["number", "text", "dictation", "repeat", "speak", "roleplay"].includes(type)) return;
    if (q.options.length < 2) ctx.addIssue({ code: "custom", message: "at least two options", path: ["options"] });
    if (type === "truefalse" && q.options.length !== 2)
      ctx.addIssue({ code: "custom", message: "true/false has two options", path: ["options"] });
    if ((type === "choice" || type === "truefalse" || type === "listen") && q.correctOptionIds.length < 1)
      ctx.addIssue({ code: "custom", message: "at least one correct option", path: ["correctOptionIds"] });
    if (type === "truefalse" && q.correctOptionIds.length !== 1)
      ctx.addIssue({ code: "custom", message: "one correct option", path: ["correctOptionIds"] });
    if (
      type === "order" &&
      (q.correctOptionIds.length !== q.options.length || new Set(q.correctOptionIds).size !== q.options.length)
    ) {
      ctx.addIssue({ code: "custom", message: "the order lists every option once", path: ["correctOptionIds"] });
    }
    if (type === "match" && q.options.some((o) => !o.match))
      ctx.addIssue({ code: "custom", message: "every option needs its match", path: ["options"] });
  });

/** Parsed authoring data for a question, including the answer used to grade it. */
export type QuizQuestion = z.infer<typeof QuizQuestion>;

/** Learner-facing shapes: answers removed. */
export interface PublicQuestion {
  id: string;
  type?: QuestionType;
  prompt: string;
  /** A picture, code example or diagram shown with the question (ADR 0594). */
  media?: QuestionMedia;
  /** For order questions in a shuffled order; for match questions the left sides. An answer may have a picture. */
  options: { id: string; text: string; picture?: QuestionPicture }[];
  multiple: boolean;
  /** Match questions: the right sides, shuffled. */
  matches?: string[];
  /** Spoken questions (ADR 0204): the language; whether there is something to hear; what to say (repeat); the role play's card. */
  language?: string;
  audio?: boolean;
  say?: string;
  roleplay?: RoleplayCard;
}

/** Returns a shuffled copy while preserving the original option order. */
export function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Builds the learner-facing view without exposing answer keys or unreleased feedback. */
export function toPublicQuestion(q: QuizQuestion): PublicQuestion {
  const type = q.type ?? "choice";
  const options = q.options.map((o) => ({ id: o.id, text: o.text, ...(o.picture ? { picture: o.picture } : {}) }));
  const base: PublicQuestion = {
    id: q.id,
    prompt: q.prompt,
    options,
    multiple: type === "choice" && q.correctOptionIds.length > 1,
  };
  if (q.type) base.type = q.type;
  if (q.media) base.media = q.media;
  // The given order would be the answer.
  if (type === "order") base.options = shuffled(options);
  if (type === "match") base.matches = shuffled(q.options.map((o) => o.match ?? ""));
  if (
    type === "number" ||
    type === "text" ||
    type === "dictation" ||
    type === "repeat" ||
    type === "speak" ||
    type === "roleplay"
  )
    base.options = [];
  if (q.language) base.language = q.language;
  // What is heard is the answer for listening and dictation: it comes only as audio.
  if (type === "listen" || type === "dictation" || type === "repeat") base.audio = true;
  if (type === "listen") base.multiple = q.correctOptionIds.length > 1;
  if (type === "repeat") base.say = q.say;
  if (type === "roleplay") base.roleplay = q.roleplay;
  return base;
}

const norm = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();

/** Words only, for dictation: case, spacing and punctuation don't count. */
const words = (v: string) => norm(v.normalize("NFC").replace(/[^\p{L}\p{N}'\s]/gu, " "));

/** Accepts exactly one numeric answer within the question’s tolerance. */
function gradeNumber(q: QuizQuestion, got: string[]): boolean {
  const n = Number(String(got[0] ?? "").replace(",", "."));
  return (
    !!q.number &&
    got.length === 1 &&
    got[0]!.trim() !== "" &&
    Number.isFinite(n) &&
    Math.abs(n - q.number.value) <= q.number.tolerance + 1e-9
  );
}

/** Grades one question by its kind (ADR 0050); multiple choice needs exactly the correct option set. */
export function gradeQuestion(q: QuizQuestion, selected: string[] | undefined): boolean {
  const got = selected ?? [];
  switch (q.type ?? "choice") {
    case "order":
      return got.length === q.correctOptionIds.length && q.correctOptionIds.every((id, i) => got[i] === id);
    case "match": {
      const pairs = new Map(got.map((g) => [g.slice(0, g.indexOf("=")), g.slice(g.indexOf("=") + 1)]));
      return (
        q.options.length > 0 &&
        q.options.every((o) => o.match !== undefined && norm(pairs.get(o.id) ?? "") === norm(o.match))
      );
    }
    case "number":
      return gradeNumber(q, got);
    case "text":
      return got.length === 1 && (q.accepted ?? []).some((a) => norm(a) === norm(got[0]!));
    case "dictation":
      return got.length === 1 && [q.say ?? "", ...(q.accepted ?? [])].some((a) => a && words(a) === words(got[0]!));
    // Practice: feedback only, never wrong (and left out of a quiz's score).
    case "repeat":
    case "speak":
    case "roleplay":
      return true;
    default: {
      const want = new Set(q.correctOptionIds);
      const set = new Set(got);
      return want.size === set.size && [...want].every((id) => set.has(id));
    }
  }
}
