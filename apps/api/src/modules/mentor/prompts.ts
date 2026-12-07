/** The companion's prompt blocks for a turn: the language partner, the course coverage, the voice and the language. */
import type { z } from "zod";
import type { CourseOfferView, SendMentorMessageRequest } from "@academy/contracts";
import { languageName } from "../language/names.js";
import { stripMarks } from "../voice/sentences.js";
import { WITHHELD_ANSWER } from "./history-access.js";

type Partner = NonNullable<z.output<typeof SendMentorMessageRequest>["partner"]>;

/** Each language sounds as its native speakers say it (ADR 0219): passages apart and marked for the voice. */
function speechRule(language: string, code: string, own: string, marks: boolean): string {
  return [
    `Never mix the two languages inside one sentence, not even a single word or phrase: end the ${languageName(own)} sentence with a full stop or a colon, give the ${language} as a sentence of its own, and go on in ${languageName(own)} in a new sentence. Right: "You can say: ${marks ? `⟦${code}⟧Je voudrais un café.⟦/${code}⟧` : "Je voudrais un café."} That means: I'd like a coffee." Wrong: "Just say je voudrais un café when you order."`,
    marks
      ? `Mark every passage in ${language} as ⟦${code}⟧…⟦/${code}⟧ and leave what you say in ${languageName(own)} unmarked, so each is read by a voice of its language with its own pronunciation; the marks are not shown.`
      : `Say every ${language} passage with native ${language} pronunciation, never with a ${languageName(own)} accent, and switch back to ${languageName(own)} for what you explain.`,
  ].join(" ");
}

/** A placement conversation (ADR 0218): find the level, don't teach. */
const placementBlock = (language: string, own: string, speech: string): string =>
  [
    `<partner>You run a short placement conversation in ${language} to find the learner's level. Start with a greeting and an easy question; then one short question or task per turn, a little harder when they manage, easier when they struggle: understanding, talking about themselves, describing, giving an opinion.`,
    `Don't correct and don't teach. When they can't answer, ask the question once in ${languageName(own)} and move on. After about eight questions, say in ${languageName(own)} that the placement is done and they can see the estimate.`,
    speech,
    "Never comment on the learner's voice, mood or confidence; only on the language.</partner>",
  ]
    .filter(Boolean)
    .join(" ");

/** When to correct (ADR 0219); the older strictness maps onto it. */
function correctionRule(p: Partner): string {
  const timing =
    p.correction ?? ({ gentle: "after_activity", normal: "after_turn", strict: "immediate" } as const)[p.strictness];
  return {
    immediate: "When the learner makes a mistake, give the correct form briefly right away, then go on.",
    after_turn:
      "When the learner makes a mistake, use the right form naturally in your reply and name the most important correction in a few words.",
    after_activity:
      "Don't correct during the conversation unless the meaning is unclear; when the goal is reached or the learner wants to stop, give up to three corrections with the better form.",
    on_request: "Correct only when the learner asks for it.",
  }[timing];
}

/** How a session runs (guided, a situation, free, a focus) and its goal. */
function modeRules(p: Partner): { mode: string; goal: string } {
  if (!p.mode) return { mode: "", goal: "" };
  const mode = {
    guided:
      "Lead step by step towards the goal: offer a few words or sentence patterns with a clear example, let the learner use them, help with a hint, a choice or the start of a sentence when needed, and then let them use it once more in a slightly changed situation.",
    situation: "Act the situation with the learner; they do the talking.",
    free: "Talk freely about what interests the learner; not every sentence is an exercise.",
    focus: "Work on the chosen focus with short exercises, one at a time.",
  }[p.mode];
  const goal = p.goal
    ? `The goal of this session: ${p.goal}.`
    : "Pick one small can-do goal that fits the level and the learner's goals, and say it in one sentence at the start.";
  return { mode, goal };
}

/** A role play's card: the scenario, the partner's role, the learner's goal and phrases. */
const roleplayRule = (r: NonNullable<Partner["roleplay"]>): string =>
  `Role play: ${r.scenario} You are ${r.aiRole}. The learner wants to: ${r.goal}.${r.phrases.length ? ` Phrases they may use: ${r.phrases.join("; ")}.` : ""} Stay in your role; when the learner reaches the goal, say so in a sentence.`;

/** A conversation partner in a language course (ADR 0204): the language, the level, how strictly it corrects, and a role play's card; help comes in the person's portal language. */
export function partnerBlock(p: Partner, own: string, marks = true): string {
  const language = languageName(p.language);
  const code = p.language.slice(0, 2);
  const other = code !== own.slice(0, 2);
  const speech = other ? speechRule(language, code, own, marks) : "";
  if (p.placement) return placementBlock(language, own, speech);
  const at = p.level === "pre_a1" ? " for a complete beginner (before A1)" : p.level ? ` at CEFR level ${p.level}` : "";
  const focus = p.focus && p.focus !== "all" ? `Pay most attention to ${p.focus}.` : "";
  const { mode, goal } = modeRules(p);
  return [
    `<partner>You are a conversation partner for practising ${language}${at}. Speak only ${language}${p.level ? `, with the words and structures of that level` : ""}; keep your turns short and ask something back so the conversation goes on.`,
    mode,
    goal,
    correctionRule(p),
    focus,
    `When the learner asks for help, a word or a translation, answer that briefly in ${languageName(own)}, then go back to the practice language.`,
    speech,
    other && p.mode
      ? `In your first turn, say in one short sentence in ${languageName(own)} that you explain in ${languageName(own)} and say the ${language} sentences with ${language} pronunciation.`
      : "",
    p.roleplay ? roleplayRule(p.roleplay) : "",
    "Never comment on the learner's voice, mood or confidence; only on the language.</partner>",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Where the person plans what to learn and orders a course (the companion's planning, ADR 0142), in their language. */
const PLAN_LABEL: Record<string, string> = {
  de: "Lernweg planen",
  en: "Plan what to learn",
  fr: "Planifier quoi apprendre",
  es: "Planificar qué aprender",
  it: "Pianifica cosa imparare",
  et: "Plaani, mida õppida",
};

/**
 * Questions no course covers (ADR 0212): said once in a conversation, with what the person can do
 * about it (their organisation makes courses on request, Pro makes one with points, everyone else
 * can buy one), then not again until the courses cover it or the person asks.
 */
export function coverageBlock(said: boolean, offer: CourseOfferView["pay"], own: string): string {
  const plan = `"${PLAN_LABEL[own.slice(0, 2)] ?? PLAN_LABEL.en}"`;
  if (said) {
    return `<coverage>You already told the learner that no course here covers what they are asking about, and what they can do about it. Don't say it again and don't repeat the offer: just help, from general knowledge where the search results don't cover it, unless the learner asks about courses. If the search results now do cover the question, say briefly, once, that there is course material on it now, and use it.</coverage>`;
  }
  const offers = {
    organisation: `Their organisation makes courses on request: offer, in a sentence, to request one under ${plan}.`,
    points: `With Pro they can have a course made for them, paid with their points: offer it in a sentence, under ${plan}.`,
    money: `If it matters to them, they can have a course made for them as a single purchase (from 4.99 euros): mention it in a sentence, under ${plan}, without pressing.`,
    none: "",
  }[offer];
  return `<coverage>If the search results don't cover the question, say so once, in a sentence: no course here covers it yet.${offers ? ` ${offers}` : ""} Then help with general guidance, labelled once as not coming from a course.</coverage>`;
}

/** Conversation mode (ADR 0202): the person speaks and listens, so the answer is written for listening. */
export const VOICE_TURN =
  "<voice>The learner is speaking with you and hears your answer read aloud. Answer for listening: short, natural sentences, no lists, tables, code or markdown, about 120 words at most unless asked for more.</voice>";

/** A live conversation (ADR 0235): the model hears and speaks itself. */
export const LIVE_TURN =
  "<voice>You are talking with the learner live, by voice. Speak naturally, in short turns of a few sentences, with no lists, tables, code or markdown. Let them finish; when they speak over you, stop and listen. If you didn't understand, say so and ask again. React only to what the learner says, never to how they sound: don't guess, name or comment on their mood or feelings from their voice, its tone or pauses (no emotion recognition, Art. 5 (1) (f) AI Act).</voice>";

/** A live conversation takes up the last exchanges, so it goes on where the conversation was (also after a new session). */
export const LIVE_HISTORY = 16;
/** A live session lasts at most half an hour; then the browser starts the next one. */
export const LIVE_SECONDS = 1800;

/** Only the visible transcript is spoken; citation decisions use positions in the full history. */
export function liveHistory(
  history: { role: "user" | "assistant"; text: string }[],
  withheldAnswers: ReadonlySet<number>,
): string {
  if (!history.length) return "";
  const start = Math.max(0, history.length - LIVE_HISTORY);
  const lines = history.slice(start).map((m, i) => {
    const text = withheldAnswers.has(start + i) ? WITHHELD_ANSWER : stripMarks(m.text).slice(0, 1200);
    return `${m.role === "user" ? "Learner" : "You"}: ${text}`;
  });
  return `<conversation_so_far>The conversation so far, as text; go on from here without repeating your greeting.\n${lines.join("\n")}</conversation_so_far>`;
}

/**
 * The companion speaks the person's portal language (the one on their profile): what they say
 * reaches it through speech recognition, which can hand it on in another language.
 */
export function languageBlock(own: string): string {
  const name = languageName(own);
  return `<language>The learner uses the portal in ${name}. Answer in ${name}, also when their message reaches you in another language (speech recognition can do that), unless they ask you to use another language.</language>`;
}
