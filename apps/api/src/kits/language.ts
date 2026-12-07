/**
 * Topic kits that teach a language (ADR 0204): the language taught (`targetLanguage`) at a CEFR
 * level, explained in the kit's own language. Everything language-specific of the planner and the
 * block factory sits here; they call it where a topic teaches a language.
 *
 * - No code: the factory's run and security stages already stand still for topics without a lab
 *   language, so a language block goes write → review → claims (grammar rules need no web source).
 * - The review is a language check by another provider: correct, natural, at the level.
 * - Audio is made when a lesson's question is first heard, and heard back there (lesson audio).
 */

import { languageName } from "@academy/contracts";
import type { KitWorkPath } from "@academy/contracts";
import { sourceRule } from "./paths.js";

const nameOf = (code: string) => languageName(code.slice(0, 2));

/** What a learner can do at each level (CEFR global scale, short). */
const CAN_DO: Record<string, string> = {
  A1: "understand and use familiar everyday expressions and very basic phrases; introduce themselves; ask and answer simple personal questions, if the other person talks slowly and clearly",
  A2: "understand frequently used expressions on immediate relevance (personal and family information, shopping, work, local geography); communicate in simple routine tasks; describe their background in simple terms",
  B1: "understand the main points of clear standard input on familiar matters; deal with most situations while travelling; produce simple connected text; describe experiences, hopes and give brief reasons",
  B2: "understand the main ideas of complex text; interact with a degree of fluency and spontaneity with native speakers; produce clear, detailed text and explain a viewpoint",
  C1: "understand demanding, longer texts and implicit meaning; express ideas fluently and spontaneously; use language flexibly for social, academic and professional purposes",
  C2: "understand with ease virtually everything heard or read; express themselves spontaneously, very fluently and precisely, differentiating finer shades of meaning",
};

export interface LanguageTopic {
  targetLanguage: string | null;
  cefr: string | null;
}

export const teachesLanguage = (t: LanguageTopic): t is { targetLanguage: string; cefr: string | null } =>
  !!t.targetLanguage;

/** Lines for the course design's head: what the course teaches and how it is practised. */
export function languagePlanContext(t: LanguageTopic): string {
  if (!teachesLanguage(t)) return "";
  const level = t.cefr ?? "A1";
  return [
    `This course teaches ${nameOf(t.targetLanguage)} up to CEFR level ${level}: at the end the learner can ${CAN_DO[level] ?? CAN_DO.A1}.`,
    "Plan competencies as can-do statements per skill (listening, reading, speaking, writing, interaction, pronunciation, vocabulary, grammar), observable in a task.",
    "Blocks are of these kinds: a word field (vocabulary with its audio), a grammar point, a listening text, a dialogue, a role play, a pronunciation drill (sounds and minimal pairs).",
    "Practice uses the platform's spoken questions: listen (hear, then choose), dictation (hear, then type), repeat (say it, with pronunciation feedback), speak (answer a task aloud, with feedback), roleplay (a conversation with the AI in a role); and flashcards with audio. There is no code lab.",
    "Speaking practice is feedback for the learner; the proofs that count are listening, dictation and written tasks.",
  ].join("\n");
}

/** The writer's instructions for a block of a language topic (instead of the code ones). */
export function languageWriterSystem(
  t: { title: string; targetLanguage: string; cefr: string | null; workPath: KitWorkPath },
  writtenIn: string,
): string {
  const target = nameOf(t.targetLanguage);
  const level = t.cefr ?? "A1";
  return [
    `You write one teaching block of a ${target} course (CEFR ${level}) titled ${t.title}. Explanations are in ${writtenIn}; everything the learner hears, reads or says in the language is in ${target}, at level ${level} (only the words and structures this level and the earlier blocks have).`,
    "sections: the explanation of the language point, how it works and how it differs from the learner's own language, with natural examples.",
    `examples: short dialogues or sentences in ${target}, each with its translation into ${writtenIn} in the description; leave files empty.`,
    `exercises: tasks with a model answer in ${target} (fill in, transform, answer a question, write a short text); leave files and tests empty.`,
    `flashcards: the block's words and phrases, front in ${target}, back the meaning in ${writtenIn}.`,
    `questions: understanding and use of the language (choose the right form, the right reply); options in ${target}.`,
    "mistakes: the ones learners with this background really make. claims: only grammar or usage rules a reference grammar states; no web pages are needed for them.",
    sourceRule(t.workPath),
  ].join("\n\n");
}

/** The second provider's check of a language block. */
export function languageReviewSystem(
  t: { title: string; targetLanguage: string; cefr: string | null },
  writtenIn: string,
): string {
  const target = nameOf(t.targetLanguage);
  const level = t.cefr ?? "A1";
  return [
    `You check one teaching block of a ${target} course (CEFR ${level}) titled ${t.title}, explained in ${writtenIn}, written by another model, as a native-speaking teacher would before it goes to every learner.`,
    `High severity: any ${target} that is wrong or unnatural, a translation that misleads, an explanation of grammar that is wrong, words or structures well above ${level}, or a competency not taught or practised. Low: style.`,
    "passed is true only without high-severity issues. Give each issue's part, the problem and the fix.",
  ].join("\n\n");
}
