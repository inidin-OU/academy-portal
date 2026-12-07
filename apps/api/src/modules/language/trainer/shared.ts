/**
 * The language trainer's sealed fields, rows, AI output shapes and pure helpers: shared by the trainer's
 * route parts and its exported functions, so none of them imports back from trainer.ts.
 */
import { z } from "zod";
import {
  cefrLevels,
  type EvidenceStage,
  languageSkills,
  type LanguageProfileView,
  type LanguageSkill,
  type CorrectionFocus,
  type CorrectionTiming,
  type PracticeMode,
  type PracticeSessionView,
  SkillLevel,
} from "@academy/contracts";

/** Sealed under the person's key (ADR 0218): what they want and how well they do each skill. */
export const F_PROFILE = "language_profiles.profile";
/** A session's goal and situation (ADR 0219). */
export const F_SESSION = "language_sessions.plan";
/** What a session taught, and the can-do and help of evidence (ADR 0220). */
export const F_LEARNED = "language_sessions.learned";
export const F_EVIDENCE = "language_evidence.detail";
export const F_TEXT = "mentor_messages.text";

/** When a can-do comes back, by how far it has come: soon when new, later once it holds. */
export const REVIEW_DAYS: Record<EvidenceStage, number> = { met: 1, helped: 2, alone: 4, again: 10 };
/** Without evidence (minors, ADR 0217): a finished session's goal comes back after this many days. */
export const SESSION_REVIEW_DAYS = 3;
/** A skill's level rises once this many reliable pieces of evidence managed alone show it, one of them later again. */
export const RISE_AFTER = 3;

export interface EvidenceRow {
  id: string;
  skill: LanguageSkill;
  level: Exclude<z.infer<typeof SkillLevel>, "unknown">;
  stage: EvidenceStage;
  reliability: "high" | "medium" | "low";
  detail: unknown;
  observedAt: Date;
  nextReviewAt: Date;
}

export const LearnedOutput = z.object({
  summary: z.string().max(1500),
  words: z.array(z.object({ word: z.string().max(120), meaning: z.string().max(200) })).max(15),
  evidence: z
    .array(
      z.object({
        skill: z.enum(languageSkills),
        level: z.enum(cefrLevels),
        canDo: z.string().max(200),
        stage: z.enum(["met", "helped", "alone"]),
        helps: z.array(z.string().max(120)).max(3),
        reliability: z.enum(["high", "medium", "low"]),
      }),
    )
    .max(6),
});

export interface SessionRow {
  id: string;
  language: string;
  conversationId: string;
  mode: PracticeMode;
  correction: CorrectionTiming;
  focus: CorrectionFocus;
  plan: unknown;
  status: PracticeSessionView["status"];
  createdAt: Date;
  updatedAt: Date;
}
export interface SessionPlan {
  goal: string | null;
  situation: PracticeSessionView["situation"];
}

export interface Stored {
  helpLanguage: string;
  goals: string[];
  purpose: string | null;
  skills: Partial<Record<LanguageSkill, z.infer<typeof SkillLevel>>>;
  source: LanguageProfileView["source"];
}

export interface Row {
  id: string;
  language: string;
  profile: unknown;
  placedAt: Date | null;
  updatedAt: Date;
}

export const LangParams = z.object({ language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/) });

export const unknownSkills = () =>
  Object.fromEntries(languageSkills.map((s) => [s, "unknown"])) as Record<LanguageSkill, z.infer<typeof SkillLevel>>;

/** All skills not known yet take the person's own guess. */
export const withGuess = (skills: Stored["skills"], level: z.infer<typeof SkillLevel>) =>
  Object.fromEntries(
    languageSkills.map((s) => [s, skills[s] && skills[s] !== "unknown" ? skills[s] : level]),
  ) as Stored["skills"];

export const PlacementOutput = z.object({
  skills: z.object(
    Object.fromEntries(languageSkills.map((s) => [s, SkillLevel])) as Record<LanguageSkill, typeof SkillLevel>,
  ),
});
