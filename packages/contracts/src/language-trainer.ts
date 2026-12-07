import { z } from "zod";
import { cefrLevels } from "./api";

/**
 * The language trainer (ADR 0218): an ability of the learning companion. A person's languages, each
 * with what they want, their help language and how well they do each skill, as far as known.
 */
export const languageSkills = [
  "listening",
  "reading",
  "speaking",
  "writing",
  "interaction",
  "pronunciation",
  "vocabulary",
  "grammar",
] as const;
export type LanguageSkill = (typeof languageSkills)[number];

/** A skill's level: a CEFR level (before A1 included), or not known yet. */
export const SkillLevel = z.enum(["unknown", ...cefrLevels]);
export type SkillLevel = z.infer<typeof SkillLevel>;

const LanguageCode = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/);

export interface LanguageProfileView {
  language: string;
  /** The language explanations come in (by default the portal language). */
  helpLanguage: string;
  goals: string[];
  purpose: string | null;
  skills: Record<LanguageSkill, SkillLevel>;
  /** none: nothing known; self: the person's own guess; placement: an AI estimate from a placement conversation; evidence: risen from what they showed in sessions (ADR 0220). */
  source: "none" | "self" | "placement" | "evidence";
  placedAt: string | null;
  updatedAt: string;
}

export interface MyLanguagesView {
  languages: LanguageProfileView[];
  /** Placement and learning evidence are open to me (closed to minors unless their organisation switched them on, ADR 0217). */
  placement: boolean;
  /**
   * Learning evidence ("learned today" notes that can raise my level, ADR 0220, 0301). available:
   * my organisation documented and switched it on (always for free learners), and I didn't object
   * to profiling or restrict evaluation; recording: my own choice, off until I switch it on.
   * Evidence is recorded only when both are true. blocked: why it isn't available (organisation:
   * switched off there; rights: my objection or restriction; other: age policy or AI closed to me).
   */
  evidence: { available: boolean; recording: boolean; blocked: "organisation" | "rights" | "other" | null };
}

/** My own switch "Record learning evidence" in the language trainer (ADR 0301). */
export const SetEvidenceRecordingRequest = z.object({ recording: z.boolean() });
export type SetEvidenceRecordingRequest = z.infer<typeof SetEvidenceRecordingRequest>;

export const AddLanguageRequest = z.object({
  language: LanguageCode,
  helpLanguage: LanguageCode.optional(),
  goals: z.array(z.string().trim().min(1).max(200)).max(8).default([]),
  purpose: z.string().trim().max(300).nullable().default(null),
  /** The person's own guess of their level, for all skills not known yet. */
  level: SkillLevel.optional(),
});
export type AddLanguageRequest = z.input<typeof AddLanguageRequest>;

export const UpdateLanguageRequest = z.object({
  helpLanguage: LanguageCode.optional(),
  goals: z.array(z.string().trim().min(1).max(200)).max(8).optional(),
  purpose: z.string().trim().max(300).nullable().optional(),
  level: SkillLevel.optional(),
});
export type UpdateLanguageRequest = z.input<typeof UpdateLanguageRequest>;

/** After a placement conversation (partner with `placement: true`): its estimate becomes the profile's. */
export const FinishPlacementRequest = z.object({ conversationId: z.uuid() });
export type FinishPlacementRequest = z.infer<typeof FinishPlacementRequest>;

/** How a practice session goes (ADR 0219): led step by step, a situation to act, free talk, or one thing to work on. */
export const practiceModes = ["guided", "situation", "free", "focus"] as const;
export type PracticeMode = (typeof practiceModes)[number];
/** When mistakes are corrected: right away, in the reply, after the activity, or only when asked. */
export const correctionTimings = ["immediate", "after_turn", "after_activity", "on_request"] as const;
export type CorrectionTiming = (typeof correctionTimings)[number];
export const correctionFocuses = ["all", "grammar", "vocabulary", "pronunciation", "fluency"] as const;
export type CorrectionFocus = (typeof correctionFocuses)[number];

const Situation = z.object({
  scenario: z.string().trim().min(1).max(500),
  aiRole: z.string().trim().min(1).max(200),
  goal: z.string().trim().min(1).max(300),
});

export const StartSessionRequest = z.object({
  mode: z.enum(practiceModes),
  /** A small can-do goal; without one the partner picks one fitting the level and the person's goals. */
  goal: z.string().trim().max(300).optional(),
  situation: Situation.optional(),
  correction: z.enum(correctionTimings).optional(),
  focus: z.enum(correctionFocuses).optional(),
});
export type StartSessionRequest = z.input<typeof StartSessionRequest>;

export const UpdateSessionRequest = z.object({
  status: z.enum(["active", "paused", "done"]).optional(),
  correction: z.enum(correctionTimings).optional(),
  focus: z.enum(correctionFocuses).optional(),
});
export type UpdateSessionRequest = z.input<typeof UpdateSessionRequest>;

export interface PracticeSessionView {
  id: string;
  language: string;
  conversationId: string;
  mode: PracticeMode;
  goal: string | null;
  situation: z.infer<typeof Situation> | null;
  correction: CorrectionTiming;
  focus: CorrectionFocus;
  status: "active" | "paused" | "done";
  createdAt: string;
  updatedAt: string;
}

/** How far a can-do goal has come (ADR 0220): came across it, with help, alone, alone again later. */
export const evidenceStages = ["met", "helped", "alone", "again"] as const;
export type EvidenceStage = (typeof evidenceStages)[number];

export interface LanguageEvidenceView {
  id: string;
  skill: LanguageSkill;
  level: Exclude<SkillLevel, "unknown">;
  canDo: string;
  stage: EvidenceStage;
  helps: string[];
  reliability: "high" | "medium" | "low";
  observedAt: string;
  nextReviewAt: string;
}

/** "Learned today" after a session: a short summary and the new words; evidence when it is open to me. */
export interface LearnedView {
  summary: string;
  words: { word: string; meaning: string }[];
  /** Null when placement and evidence are closed to me (minors, ADR 0217). */
  evidence: LanguageEvidenceView[] | null;
}

/** What to come back to: due can-do goals (from evidence, or from finished sessions when evidence is closed). */
export interface LanguageProgressView {
  due: { canDo: string; skill: LanguageSkill | null; since: string }[];
  evidence: LanguageEvidenceView[] | null;
}
