import { z } from "zod";

export const SaveJobProfile = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).default(""),
  active: z.boolean().default(true),
  targets: z
    .array(z.object({ skillId: z.uuid(), level: z.number().int().min(1).max(5) }))
    .min(1)
    .max(100),
});
export const ReviseJobProfile = SaveJobProfile.extend({ revision: z.number().int().positive() });
export const CreateJobSkill = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(160),
});
export const AssignJobProfile = z.object({ profileId: z.uuid().nullable(), previousProfileId: z.uuid().nullable() });
export const RecordSkillAssessment = z.object({
  skillId: z.uuid(),
  level: z.number().int().min(0).max(5),
  reason: z.string().trim().min(1).max(2000),
  validUntil: z.iso.date().nullable().default(null),
  previousId: z.uuid().nullable(),
});
export const WithdrawSkillAssessment = z.object({ reason: z.string().trim().min(1).max(1000) });
export const SkillMatrixQuery = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  profileId: z.uuid().optional(),
  teamId: z.uuid().optional(),
  search: z.string().trim().max(100).default(""),
});
export type SaveJobProfile = z.input<typeof SaveJobProfile>;
export type ReviseJobProfile = z.input<typeof ReviseJobProfile>;
export type AssignJobProfile = z.input<typeof AssignJobProfile>;
export type RecordSkillAssessment = z.input<typeof RecordSkillAssessment>;
export interface JobSkill {
  id: string;
  key: string;
  name: string;
}
export interface JobProfile {
  id: string;
  name: string;
  description: string;
  active: boolean;
  revision: number;
  targets: { skillId: string; level: number }[];
}
export interface SkillPerson {
  userId: string;
  name: string;
  jobTitle: string | null;
  department: string | null;
  profileId: string | null;
}
export interface SkillAssessment {
  id: string;
  skillId: string;
  level: number;
  reason: string;
  assessorId: string | null;
  assessorName: string | null;
  createdAt: string;
  validUntil: string | null;
  withdrawnAt: string | null;
  withdrawalReason: string | null;
}
export interface SkillGap {
  skillId: string;
  name: string;
  target: number;
  level: number | null;
  status: "met" | "gap" | "unknown" | "expired" | "withdrawn";
  latestId: string | null;
  /** Learning model evidence only, never a professional proficiency level. */
  learningEstimate: number | null;
  learningEvidence: number;
  /**
   * The estimate is withheld from others: the person objected to profiling or restricted the
   * evaluation of their learning (ADR 0293, 0301). Shown as "not available", never as a low value.
   */
  learningEstimateWithheld: boolean;
}
export interface SkillDevelopment {
  person: SkillPerson;
  profile: JobProfile | null;
  skills: SkillGap[];
  history: SkillAssessment[];
  historyTruncated: boolean;
  canAssess: boolean;
  canAssign: boolean;
  /**
   * Whether others see the person's learning estimate here (ADR 0328); "shown" in the person's own
   * view, which always has it.
   */
  staffEstimate: StaffEstimateState;
  /** The viewer may confirm the purpose, or switch the estimate off (an administrator or HR, signed in). */
  canDecideStaffEstimate: boolean;
}
export interface JobProfileOptions {
  profiles: JobProfile[];
  skills: JobSkill[];
  canManage: boolean;
  canReview: boolean;
  teams: { id: string; name: string }[];
}
export interface SkillMatrix {
  people: { person: SkillPerson; profile: JobProfile | null; skills: SkillGap[] }[];
  total: number;
  offset: number;
  limit: number;
  /** Whether the learning estimate of others is shown (ADR 0328). */
  staffEstimate: StaffEstimateState;
  canDecideStaffEstimate: boolean;
}

/**
 * The learning estimate for staff (`staff_p_mastery`, ADR 0272), switched per organisation (ADR
 * 0328): what administrators, HR, managers and trainers see of a person's learning estimate in the
 * skill matrix, skill development, the course analytics' skills and the organisation's exports.
 * shown: on, and an administrator or HR confirmed it isn't used to evaluate performance (EU AI Act
 * Annex III No. 4(b)); unconfirmed: on, but nobody confirmed yet, so others don't see it; off:
 * switched off. The person always sees their own.
 */
export const staffEstimateStates = ["shown", "unconfirmed", "off"] as const;
export type StaffEstimateState = (typeof staffEstimateStates)[number];

/** GET /v1/admin/staff-estimate. */
export interface StaffEstimateView {
  enabled: boolean;
  state: StaffEstimateState;
  /** The latest confirmation; it counts only while the switch has stayed on since. */
  confirmation: { at: string; byName: string | null } | null;
}

/**
 * PUT /v1/admin/staff-estimate. On needs the confirmation, unless it is on and confirmed already;
 * the confirmation alone (enabled: true) is how the first use of the skill matrix records it.
 */
export const SaveStaffEstimateRequest = z.object({
  enabled: z.boolean(),
  notForPerformanceEvaluation: z.literal(true).optional(),
});
export type SaveStaffEstimateRequest = z.input<typeof SaveStaffEstimateRequest>;
