import { z } from "zod";
import { Role } from "./api";

// ── Teams and required trainings ─────────────────────────────────────────

export const TeamSource = z.enum(["manual", "entra", "google", "scim", "hr", "rule"]);
export type TeamSource = z.infer<typeof TeamSource>;

/**
 * The roles a team can give its members (the database's `teams_grants_role_check`): never global
 * administrator, accounting or HR, which a global administrator gives one person at a time.
 */
export const TeamRole = z.enum(["org_admin", "trainer", "mentor", "mentee", "student"]);
export type TeamRole = z.infer<typeof TeamRole>;

export const CreateTeamRequest = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).default(""),
  /** A role the members get in the organisation while they are in the team. */
  grantsRole: TeamRole.nullable().default(null),
  /**
   * Members come from this group of the organisation's directory, read through its company sign-in:
   * Microsoft Entra (the group's object id) or Google Workspace (the group's email).
   */
  directory: z.object({ connectionId: z.uuid(), groupId: z.string().trim().min(1).max(200) }).optional(),
});
export type CreateTeamRequest = z.input<typeof CreateTeamRequest>;

export const UpdateTeamRequest = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000),
    grantsRole: TeamRole.nullable(),
  })
  .partial();
export type UpdateTeamRequest = z.infer<typeof UpdateTeamRequest>;

/** A group in the organisation's Microsoft Entra directory. */
export interface EntraGroup {
  id: string;
  displayName: string;
  mail: string | null;
}

export const TeamMembersRequest = z.object({ userIds: z.array(z.uuid()).min(1).max(1000) });
export type TeamMembersRequest = z.infer<typeof TeamMembersRequest>;

export const TrainingKind = z.enum(["mandatory", "optional"]);
export type TrainingKind = z.infer<typeof TrainingKind>;

const requirementSettings = {
  kind: TrainingKind,
  /** Days to complete after being assigned (or joining the team). */
  dueDays: z.number().int().min(1).max(730),
  /** Recurring trainings: valid this many months after completion; null = once. */
  recurMonths: z.number().int().min(1).max(120).nullable(),
  /** The next round opens this many days before the last one runs out. */
  renewDays: z.number().int().min(1).max(365),
};

export const CreateRequirementRequest = z.object({
  courseId: z.uuid(),
  ...requirementSettings,
  dueDays: requirementSettings.dueDays.default(30),
  recurMonths: requirementSettings.recurMonths.default(null),
  renewDays: requirementSettings.renewDays.default(30),
});
export type CreateRequirementRequest = z.input<typeof CreateRequirementRequest>;

/** Changes apply to the rounds that open from now on. */
export const UpdateRequirementRequest = z.object(requirementSettings).partial();
export type UpdateRequirementRequest = z.infer<typeof UpdateRequirementRequest>;

export interface TeamSummary {
  id: string;
  name: string;
  description: string;
  source: TeamSource;
  grantsRole: Role | null;
  members: number;
  requirements: number;
  /** Entra teams: the company sign-in, the group, and how the last sync went. */
  connectionId: string | null;
  externalId: string | null;
  syncedAt: string | null;
  syncError: string | null;
  createdAt: string;
}

export interface TeamMemberView {
  userId: string;
  name: string;
  email: string;
  source: "manual" | "sync";
  addedAt: string;
}

export interface TrainingRequirementView {
  id: string;
  course: { id: string; title: string };
  kind: TrainingKind;
  dueDays: number;
  recurMonths: number | null;
  renewDays: number;
  createdAt: string;
}

export interface TeamDetail extends TeamSummary {
  people: TeamMemberView[];
  trainings: TrainingRequirementView[];
}

/** One round of a required training for one person. */
export interface TrainingRecordView {
  id: string;
  evidenceKind: import("./external-evidence").EvidenceKind;
  evidenceId: string | null;
  status: "open" | "completed" | "dropped";
  openedAt: string;
  dueAt: string;
  completedAt: string | null;
  /** Average of the best quiz results of the round (0..1); null without quizzes. */
  score: number | null;
  passed: boolean | null;
  validUntil: string | null;
  /** The course version the round was completed with (ADR 0040); null for other evidence or before versions. */
  courseVersion: number | null;
  /** Some of the round's learning was completed with an earlier version. */
  mixedVersions: boolean;
  /** Some of the round's learning happened before versions existed: what it covered is not known. */
  versionUnknown: boolean;
}

/**
 * done: completed and still valid (green); open: due date ahead (yellow); overdue: a mandatory
 * training past its due date, or no longer valid (red).
 */
export type TrainingState = "done" | "open" | "overdue";

export interface MyTraining {
  requirementId: string;
  team: { id: string; name: string };
  course: { id: string; title: string };
  kind: TrainingKind;
  state: TrainingState;
  dueAt: string | null;
  validUntil: string | null;
  /** Rounds, newest first. */
  history: TrainingRecordView[];
}

// ── Compliance: who has done their required trainings ──────────────────────

export interface ComplianceCounts {
  done: number;
  open: number;
  overdue: number;
}

/** One requirement across the team's members. */
export interface ComplianceRequirement {
  requirementId: string;
  team: { id: string; name: string };
  course: { id: string; title: string };
  kind: TrainingKind;
  dueDays: number;
  recurMonths: number | null;
  counts: ComplianceCounts;
}

/** A member and their current round of one requirement. */
export interface CompliancePerson {
  userId: string;
  name: string;
  email: string;
  state: TrainingState;
  dueAt: string | null;
  completedAt: string | null;
  score: number | null;
  passed: boolean | null;
  validUntil: string | null;
  /** The person's zone (ADR 0535 addendum Z6): their deadlines end at 24:00 there; the web shows them in it. */
  timeZone: string;
}

export interface ComplianceRequirementDetail extends ComplianceRequirement {
  people: CompliancePerson[];
}

/** The printable certificate of one completed round of a required training. */
export interface TrainingCertificate {
  id: string;
  evidenceKind: import("./external-evidence").EvidenceKind;
  person: string;
  organisation: string;
  team: string;
  /** id null: the course was deleted since (ADR 0566); its title stays. */
  course: { id: string | null; title: string };
  completedAt: string;
  /** The learner's zone at completion: the certificate names its days there (ADR 0535, W7). */
  timeZone?: string;
  validUntil: string | null;
  score: number | null;
  /** The Open Badge behind it, which anyone can verify. */
  badgeId: string | null;
  verifyUrl: string | null;
}
