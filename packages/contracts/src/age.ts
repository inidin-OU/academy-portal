import { z } from "zod";

/**
 * Organisation kinds, age groups and a person's status (ADR 0216). The platform defines them; for
 * the launch only companies can be made, with people from 14 (apprentices, dual study, work
 * experience) and free learners from 18. Schools and kindergartens come later.
 */
export const organisationKinds = ["business", "university", "nonprofit", "school", "kindergarten"] as const;
export const OrganisationKind = z.enum(organisationKinds);
export type OrganisationKind = z.infer<typeof OrganisationKind>;

/** Youngest first. No date of birth is kept: only the group. */
export const ageGroups = ["under_6", "6_9", "10_13", "14_15", "16_17", "18_plus"] as const;
export const AgeGroup = z.enum(ageGroups);
export type AgeGroup = z.infer<typeof AgeGroup>;

/** A person's status in their organisation. */
export const engagementKinds = [
  "employee",
  "apprentice",
  "dual_student",
  "working_student",
  "intern",
  "pupil_internship",
  "trainee",
  "temporary",
  "external",
  "manager",
  "other",
] as const;
export const EngagementKind = z.enum(engagementKinds);
export type EngagementKind = z.infer<typeof EngagementKind>;

/** Why the AI is closed to a person, by the learner policy (null: open). age_required: not told yet; minor_not_enabled: the organisation hasn't opened the AI to minors; not_for_minors: a feature not made for them; assessment_off: placement and evidence are off for them; function_off: the organisation switched this AI function off (ADR 0291); processing_restricted: the person restricted the processing of their data (Art. 18 GDPR, ADR 0293). */
export type PolicyBlock =
  "age_required" | "minor_not_enabled" | "not_for_minors" | "assessment_off" | "function_off" | "processing_restricted";

/**
 * My age group and status (GET /v1/me/age): the one that counts (the younger while what I said and
 * what my organisation set differ), where each comes from, what I still have to answer, and what I
 * can choose.
 */
export interface MyAgeView {
  ageGroup: AgeGroup | null;
  self: AgeGroup | null;
  organisation: AgeGroup | null;
  /** An organisation's account: its administrators manage age and status; a platform account: I do. */
  managed: boolean;
  /** What I said and what my organisation set differ; the younger counts until they settle it. */
  conflict: boolean;
  engagement: EngagementKind | null;
  engagementSource: "self" | "organisation" | "import" | "sso" | null;
  /** What I still have to answer before the AI opens. */
  needs: ("age" | "engagement")[];
  ageOptions: AgeGroup[];
  engagementOptions: { key: EngagementKind; minAge: number }[];
  /** Whether the AI is open to me, and why not. */
  ai: { allowed: boolean; reason: PolicyBlock | null };
}

export const SaveMyAgeRequest = z.object({
  ageGroup: AgeGroup,
  engagement: EngagementKind.optional(),
});
export type SaveMyAgeRequest = z.infer<typeof SaveMyAgeRequest>;

/** An administrator sets a person's age group and status (Manage → People); null leaves one as it is. */
export const SetPersonAgeRequest = z.object({
  ageGroup: AgeGroup.nullable().default(null),
  engagement: EngagementKind.nullable().default(null),
});
export type SetPersonAgeRequest = z.infer<typeof SetPersonAgeRequest>;

/**
 * "Minors in training" (ADR 0217): the organisation lets people under 18 use the AI features made
 * for them, with their protections; placement and learning evidence for minors are a second switch.
 */
export interface OrgMinorsView {
  enabled: boolean;
  enabledAt: string | null;
  contact: string | null;
  /** People under 18 in the organisation right now. */
  minors: number;
  assessment: { enabled: boolean; enabledAt: string | null; allowedByPlatform: boolean };
}

/** Switching it on confirms the three things; switching it off closes the AI to minors again. */
export const SaveOrgMinorsRequest = z.object({
  enabled: z.boolean(),
  /** The organisation employs these people lawfully (national law observed). */
  lawful: z.boolean().default(false),
  /** Its AI providers allow use by minors. */
  providerAllows: z.boolean().default(false),
  /** Whom a minor can turn to (trainer, HR), named by the companion. */
  contact: z.string().trim().max(200).default(""),
});
export type SaveOrgMinorsRequest = z.input<typeof SaveOrgMinorsRequest>;

/** Placement and learning evidence for minors: on only after the organisation checked them itself. */
export const SaveMinorAssessmentRequest = z.object({ enabled: z.boolean(), checked: z.boolean().default(false) });
export type SaveMinorAssessmentRequest = z.input<typeof SaveMinorAssessmentRequest>;
