import { z } from "zod";

/** Pro for learners (ADR 0100): planner, own documents, flashcards, insights; all per account. */

export interface ProStatus {
  pro: boolean;
  eligible: boolean;
}

// ── Planner ──
export interface ProGoal {
  id: string;
  title: string;
  due: string | null;
  doneAt: string | null;
  createdAt: string;
}
export interface ProStudyBlock {
  id: string;
  weekday: number;
  startMinute: number;
  minutes: number;
  title: string;
}
export interface ProPlanner {
  goals: ProGoal[];
  blocks: ProStudyBlock[];
}
export const SaveProGoal = z.object({
  title: z.string().trim().min(1).max(200),
  due: z.iso.date().nullable().default(null),
});
export const UpdateProGoal = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  due: z.iso.date().nullable().optional(),
  done: z.boolean().optional(),
});
export const SaveProStudyBlock = z.object({
  weekday: z.int().min(1).max(7),
  startMinute: z.int().min(0).max(1439),
  minutes: z.int().min(5).max(600),
  title: z.string().trim().min(1).max(200),
});
export type SaveProGoal = z.input<typeof SaveProGoal>;
export type UpdateProGoal = z.input<typeof UpdateProGoal>;
export type SaveProStudyBlock = z.input<typeof SaveProStudyBlock>;

// ── Own documents ──
export interface ProDocument {
  id: string;
  title: string;
  filename: string;
  bytes: number;
  passages: number;
  createdAt: string;
}
/** At most this many documents of at most this size each. */
export const PRO_DOCUMENTS_MAX = 50;
export const PRO_DOCUMENT_BYTES = 20 * 1024 * 1024;

// ── Flashcards ──
export interface ProDeck {
  id: string;
  title: string;
  cards: number;
  due: number;
  createdAt: string;
  /** Read aloud in this language (ADR 0204); null: the reader's. */ language: string | null;
}
export interface ProCard {
  id: string;
  deckId: string;
  front: string;
  back: string;
  dueAt: string;
  intervalDays: number;
  repetitions: number;
}
export const SaveProDeck = z.object({ title: z.string().trim().min(1).max(200) });
export const SaveProCard = z.object({
  front: z.string().trim().min(1).max(2000),
  back: z.string().trim().min(1).max(4000),
});
/** Cards written by the AI from a text the learner pastes. */
export const GenerateProCards = z.object({
  text: z.string().trim().min(50).max(20000),
  count: z.int().min(1).max(30).default(10),
});
/** 0 = forgot it entirely … 5 = knew it at once (SM-2). */
export const ReviewProCard = z.object({ grade: z.int().min(0).max(5) });
export type SaveProDeck = z.input<typeof SaveProDeck>;
export type SaveProCard = z.input<typeof SaveProCard>;
export type GenerateProCards = z.input<typeof GenerateProCards>;

/**
 * SM-2: a card answered with grade ≥ 3 comes back after 1 day, then 6, then interval × ease; a
 * lower grade starts it over. Ease moves with the grade and never drops below 1.3.
 */
export function scheduleCard(
  card: { ease: number; intervalDays: number; repetitions: number },
  grade: number,
): { ease: number; intervalDays: number; repetitions: number } {
  const ease = Math.max(1.3, card.ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  if (grade < 3) return { ease, intervalDays: 1, repetitions: 0 };
  const repetitions = card.repetitions + 1;
  const intervalDays = repetitions === 1 ? 1 : repetitions === 2 ? 6 : Math.round(card.intervalDays * ease);
  return { ease, intervalDays, repetitions };
}

// ── Insights ──
export interface ProOrganisationInsight {
  name: string;
  coursesEnrolled: number;
  lessonsCompleted: number;
  lessonsThisMonth: number;
  quizAttemptsThisMonth: number;
  /** Average quiz score this month, 0–100; null without attempts. */
  quizAverage: number | null;
}
export interface ProInsights {
  organisations: ProOrganisationInsight[];
  /** Days with any learning in the last 30 days, and the current run of days in a row (within 120 days). */
  activeDays30: number;
  streak: number;
  /** The longest run before the current one, within the same 120 days (0 without one). */
  streakBest: number;
  cardsReviewed30: number;
  cardsDue: number;
  goalsOpen: number;
  goalsDone: number;
  plannedMinutesPerWeek: number;
  monthlyEmail: boolean;
}
export const SaveProReportSettings = z.object({ monthlyEmail: z.boolean() });

/** A deck's language, for reading its cards aloud (vocabulary of a language course, ADR 0204). */
export const SetProDeckLanguage = z.object({
  language: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
    .nullable(),
});
export type SetProDeckLanguage = z.infer<typeof SetProDeckLanguage>;
