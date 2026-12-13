// The API's request and response shapes shared by the web app and the API.
import { Locale } from "./languages";
import type { CourseDesignView } from "./course-designs";
import { AgeGroup, EngagementKind } from "./age";
import type { CoverCredit } from "./images";
import { z } from "zod";

/**
 * Roles in an organisation. A person can have several (a trainer who also mentors); what each
 * allows is in permissions.ts. Without an organisation, people are students and mentees.
 * The global administrator (whoever registered the organisation) may do everything; administrators
 * run the organisation, accounting its finances, HR the development of its people (ADR 0135).
 */
export const roles = [
  "global_admin",
  "org_admin",
  "accounting",
  "hr",
  "trainer",
  "mentor",
  "mentee",
  "student",
] as const;
export const Role = z.enum(roles);
export type Role = z.infer<typeof Role>;
/** A person's roles in one organisation: at least one, each once. */
export const Roles = z
  .array(Role)
  .min(1)
  .max(roles.length)
  .transform((r) => roles.filter((x) => r.includes(x)));

export * from "./languages";

/** What a new password must contain. Kept in one place so the forms can show it as a checklist. */
export const passwordRules = ["length", "lower", "upper", "digit", "special"] as const;
export type PasswordRule = (typeof passwordRules)[number];
export const PASSWORD_MIN_LENGTH = 8;

const ruleTests: Record<PasswordRule, (p: string) => boolean> = {
  length: (p) => [...p].length >= PASSWORD_MIN_LENGTH,
  lower: (p) => /\p{Ll}/u.test(p),
  upper: (p) => /\p{Lu}/u.test(p),
  digit: (p) => /\p{Nd}/u.test(p),
  special: (p) => /[^\p{L}\p{N}]/u.test(p),
};

/** The rules a password does not meet yet (empty when it is acceptable). */
export const unmetPasswordRules = (password: string): PasswordRule[] =>
  passwordRules.filter((r) => !ruleTests[r](password));

/** At least 8 characters with lower and upper case letters, a digit and a special character. */
export const Password = z
  .string()
  .max(200)
  .refine(
    (p) => unmetPasswordRules(p).length === 0,
    "at least 8 characters with lower and upper case letters, a digit and a special character",
  );

export const slug = z
  .string()
  .min(3)
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, "lowercase letters, digits and dashes");

export const SignupRequest = z.object({
  tenantName: z.string().min(2).max(120),
  tenantSlug: slug,
  ownerName: z.string().min(1).max(120),
  ownerEmail: z.email(),
  /** Optional: without one, the owner signs in by email link or a connected account. */
  ownerPassword: Password.optional(),
  locale: Locale.optional(),
  /** The founder's time zone (an IANA name), the organisation's to begin with (ADR 0535); else Europe/Paris. */
  timeZone: z.string().trim().max(64).optional(),
  /** Data residency: the region the organisation's data must live in (defaults to the serving cell's region). */
  region: z
    .string()
    .regex(/^[a-z0-9-]{1,20}$/)
    .optional(),
  /** The kind of organisation (ADR 0216); only companies for now. */
  kind: z.literal("business").default("business"),
  /** Who it serves (ADR 0485): only its own people (the default), or outsiders too. */
  audience: z.enum(["internal", "external"]).default("internal"),
  /** For internal: the owner confirms the organisation informs its own people about their data itself. */
  staffInformed: z.boolean().optional(),
  /** The owner confirms being at least 18; without it they are asked when they first use the AI. */
  ownerAdult: z.boolean().optional(),
  /** The owner accepts the Terms for Organisations and the data processing agreement for the organisation, as a business (ADR 0260). */
  acceptTerms: z.boolean().optional(),
  /** The closed beta (ADR 0401): the code from the platform team; ignored outside the beta. */
  betaCode: z.string().trim().max(40).optional(),
});
export type SignupRequest = z.infer<typeof SignupRequest>;

export const DevLoginRequest = z.object({
  tenantSlug: slug,
  email: z.email(),
});
export type DevLoginRequest = z.infer<typeof DevLoginRequest>;

export const AuthResponse = z.object({
  token: z.string(),
  /**
   * "account": a session without an organisation (a person's own account); `user.tenantId` is "" and `user.id` the account.
   * "learner": a platform account learning at an organisation through its learner record (ADR 0023): only learning there.
   */
  kind: z.enum(["organisation", "account", "learner"]).optional(),
  user: z.object({
    id: z.uuid(),
    tenantId: z.string(),
    email: z.string(),
    name: z.string(),
    roles: z.array(Role),
    locale: Locale.nullable().optional(),
    /** Profile photo (relative to the API), or null. */
    avatarUrl: z.string().nullable().optional(),
    /**
     * The time zone the person chose (IANA), null for automatic (ADR 0535 addendum Z6): the web shows times in it,
     * else in the device's zone. Only in the person's own session, never in lists of people.
     */
    timeZone: z.string().nullable().optional(),
  }),
  /** The password just used no longer meets the rules: the web app asks for a new one. */
  passwordOutdated: z.boolean().optional(),
  /** Two-step sign-in is required for this person (an administrator) and not set up yet. */
  twoFactorRequired: z.boolean().optional(),
  /** Until when their administrator rights keep working without it (after that they pause until it is set up). */
  twoFactorDeadline: z.string().optional(),
  /** After a sign-in that passed the second step: adds a passkey for this device without a new code for ten minutes (ADR 0225). */
  passkeyGrant: z.string().optional(),
  /**
   * For the web app, whose `token` is then a handle of a session cookie (ADR 0371): what it used to
   * read from the token, the account behind the session (none for people an LMS created) and its end.
   */
  sessionAccount: z.string().nullable().optional(),
  sessionExpiresAt: z.string().optional(),
  /** A session from a foreign LMS: the one course it opens, or only the course picker. */
  sessionLms: z
    .object({ course: z.string().optional(), picker: z.literal(true).optional() })
    .nullable()
    .optional(),
});
export type AuthResponse = z.infer<typeof AuthResponse>;

export const InviteUserRequest = z.object({
  email: z.email(),
  name: z.string().min(1).max(120),
  roles: Roles,
  /** Language of the invitation email (defaults to the inviter's). */
  locale: Locale.optional(),
  /** The person's age group and status (ADR 0216); without them the person is asked at the first sign-in. */
  ageGroup: AgeGroup.optional(),
  engagement: EngagementKind.optional(),
  /**
   * Creates the local account with this start password instead of emailing an invitation: the
   * administrator hands it over, and the first sign-in with it leads to choosing an own password.
   * Refused for an address that may only sign in through the company sign-in.
   */
  startPassword: Password.optional(),
});
export type InviteUserRequest = z.infer<typeof InviteUserRequest>;
/** What happened to the invitation: emailed, email failed, or none because a start password was set. */
export type InvitationOutcome = "sent" | "failed" | "none";

export const CourseStatus = z.enum(["draft", "published", "archived"]);
export type CourseStatus = z.infer<typeof CourseStatus>;

export const learningObjectTypes = [
  "video",
  "reading",
  "quiz",
  "lab",
  "scorm",
  "live_recording",
  "presentation",
  "whiteboard",
  "diagram",
  "session",
  "assignment",
  "policy",
  "external",
] as const;
export const LearningObjectType = z.enum(learningObjectTypes);
export type LearningObjectType = z.infer<typeof LearningObjectType>;

/**
 * Types authors can add. `live_recording` is legacy: recordings of live sessions are added
 * automatically as `video` items (with `content.liveSessionId`), so nothing creates it any more.
 */
export const authorableLearningObjectTypes = [
  "video",
  "reading",
  "quiz",
  "lab",
  "presentation",
  "whiteboard",
  "diagram",
  "scorm",
  "session",
  "assignment",
  "policy",
  "external",
] as const satisfies readonly LearningObjectType[];

export const CreateCourseRequest = z.object({
  title: z.string().min(2).max(200),
  summary: z.string().max(2000).default(""),
});
export type CreateCourseRequest = z.input<typeof CreateCourseRequest>;

export const CreateModuleRequest = z.object({
  title: z.string().min(1).max(200),
});
export type CreateModuleRequest = z.infer<typeof CreateModuleRequest>;

/** A module's title; for a way of a branch point (ADR 0559) also its invitation and whether it is recommended. */
export const UpdateModuleRequest = z
  .object({
    title: z.string().min(1).max(200).optional(),
    teaser: z.string().max(500).optional(),
    recommended: z.boolean().optional(),
  })
  .refine((b) => b.title !== undefined || b.teaser !== undefined || b.recommended !== undefined, {
    message: "say what changes: title, teaser or recommended",
  });
export type UpdateModuleRequest = z.infer<typeof UpdateModuleRequest>;

const BranchWay = z.object({
  title: z.string().min(1).max(200),
  teaser: z.string().max(500).default(""),
  recommended: z.boolean().default(false),
  /** Show this course of the organisation instead of lessons of its own, frozen on its current version. */
  linkedCourseId: z.uuid().optional(),
});

/**
 * A deep dive or a choice off the main path (ADR 0559): after a lesson of a main-path module, or at the end of
 * the module when `anchorLearningObjectId` is null. A deep dive has one way; a choice two or more and asks for
 * `minCount` of them (1 when null).
 */
export const CreateBranchPointRequest = z
  .object({
    kind: z.enum(["deepening", "choice"]),
    anchorModuleId: z.uuid(),
    anchorLearningObjectId: z.uuid().nullable().default(null),
    title: z.string().max(200).default(""),
    minCount: z.number().int().min(1).max(20).nullable().default(null),
    ways: z.array(BranchWay).min(1).max(12),
  })
  .refine((b) => (b.kind === "deepening" ? b.ways.length === 1 && b.minCount === null : b.ways.length >= 2), {
    message: "a deep dive has one way and no count; a choice has two ways or more",
  });
export type CreateBranchPointRequest = z.input<typeof CreateBranchPointRequest>;

/** Moving a branch point, renaming it, or changing how many ways a choice asks for (ADR 0559). */
export const UpdateBranchPointRequest = z.object({
  anchorModuleId: z.uuid().optional(),
  anchorLearningObjectId: z.uuid().nullable().optional(),
  title: z.string().max(200).optional(),
  minCount: z.number().int().min(1).max(20).nullable().optional(),
  /** false: take over a deep dive the course factory proposed (ADR 0559). */
  proposed: z.literal(false).optional(),
});
export type UpdateBranchPointRequest = z.infer<typeof UpdateBranchPointRequest>;

export const CreateWayRequest = BranchWay;
export type CreateWayRequest = z.input<typeof CreateWayRequest>;

/**
 * A module of the main path becomes a deep dive at an anchor, or a way of a deep dive or choice goes back onto
 * the main path, after its anchor's module (ADR 0559). `dryRun` only counts whose completion would change.
 */
export const ConvertModuleRequest = z.discriminatedUnion("to", [
  z.object({ to: z.literal("main"), dryRun: z.boolean().default(false) }),
  z.object({
    to: z.literal("deepening"),
    anchorModuleId: z.uuid(),
    anchorLearningObjectId: z.uuid().nullable().default(null),
    dryRun: z.boolean().default(false),
  }),
]);
export type ConvertModuleRequest = z.input<typeof ConvertModuleRequest>;

/** Switching a way of a deep dive or choice on or off for a class (ADR 0559, per class). */
export const SetClassBranchRequest = z.object({ moduleId: z.uuid(), enabled: z.boolean() });
export type SetClassBranchRequest = z.infer<typeof SetClassBranchRequest>;

/** A way as a class has it: on or off, and how many ways its choice needs. */
export interface ClassBranchWay {
  moduleId: string;
  title: string;
  branchPointId: string;
  kind: "deepening" | "choice";
  pointTitle: string;
  need: number;
  enabled: boolean;
}

/** Taking over the linked course's newest version (ADR 0559 addendum); `dryRun` only counts. */
export const UpdateLinkRequest = z.object({ dryRun: z.boolean().default(false) });
export type UpdateLinkRequest = z.input<typeof UpdateLinkRequest>;

/** A deep dive or way copied into another course as a deep dive there, after a lesson or at a module's end. */
export const CopyWayRequest = z.object({
  courseId: z.uuid(),
  anchorModuleId: z.uuid(),
  anchorLearningObjectId: z.uuid().nullable().default(null),
});
export type CopyWayRequest = z.input<typeof CopyWayRequest>;

/** What a copy made: the new deep dive, and lessons that can't be copied (packages, live sessions). */
export interface CopyWayResult {
  branchPointId: string;
  copied: number;
  skipped: { title: string; type: string }[];
}

/** People with progress in the course, and those whose completion the change makes or takes away. */
export interface ConvertModuleResult {
  applied: boolean;
  learnersWithProgress: number;
  completionGained: number;
  completionLost: number;
}

export const CreateLearningObjectRequest = z.object({
  type: z.enum(authorableLearningObjectTypes),
  title: z.string().min(1).max(200),
  durationSeconds: z
    .number()
    .int()
    .min(0)
    .max(4 * 3600)
    .default(0),
  skillTags: z.array(z.string().min(1).max(64)).max(20).default([]),
  content: z.record(z.string(), z.unknown()).default({}),
});
export type CreateLearningObjectRequest = z.input<typeof CreateLearningObjectRequest>;

export interface LearningObject {
  id: string;
  moduleId: string;
  type: LearningObjectType;
  title: string;
  position: number;
  durationSeconds: number;
  skillTags: string[];
  content: Record<string, unknown>;
}

export interface CourseModule {
  id: string;
  courseId: string;
  title: string;
  position: number;
  learningObjects: LearningObject[];
}

export interface CourseSummary {
  id: string;
  /** A programme (ADR 0042) holds courses in blocks instead of own items. */
  kind: "course" | "program";
  title: string;
  /** A language course (ADR 0204): what it teaches; null otherwise. */
  language?: CourseLanguage | null;
  slug: string;
  summary: string;
  status: CourseStatus;
  createdAt: string;
  publishedAt: string | null;
  /** Who may learn in it: everyone in the organisation, or only people it is assigned to. */
  access: "organisation" | "restricted";
  listedPublicly: boolean;
  /** null: free. */
  priceCents: number | null;
  currency: string;
  /** For learners: when it is due for them (from their class or a personal assignment). */
  dueAt?: string | null;
  /** Cover image (relative to the API), or null. */
  coverUrl: string | null;
  /** Where the cover came from (photo library or AI); null for uploaded pictures. */
  coverCredit: CoverCredit | null;
  /** One of the course's own videos, shown as its preview. */
  previewVideoId: string | null;
  /** Average stars (1–5) from learners who finished it; null without ratings. */
  ratingAverage: number | null;
  ratingCount: number;
  /** Drafted by AI from the organisation's knowledge (ADR 0017), shown as such to authors and learners. */
  aiGenerated: boolean;
  /** Paused since then (ADR 0566): out of the catalogue, closed to new learners; null when active. Authors' lists only. */
  deactivatedAt?: string | null;
  /** Who archived it (ADR 0566): its authors restore what they archived, never what a moderation decision removed. */
  archiveReason?: "author" | "moderation" | null;
}

export const PreviewVideoRequest = z.object({ videoAssetId: z.uuid().nullable() });
export type PreviewVideoRequest = z.infer<typeof PreviewVideoRequest>;

/**
 * A way of a branch point (ADR 0559): a module of its own with its own lessons, off the main path. `teaser`
 * invites learners to a deep dive; `recommended` highlights the offer.
 */
export interface CourseBranchWay extends CourseModule {
  teaser: string;
  recommended: boolean;
  /**
   * A way that shows another course of the organisation (ADR 0559 addendum): its lessons are that course's main path
   * as the frozen version holds them. `available` false: the link may not be used now (the course got a price, is in
   * an offer, was withdrawn); learners don't see such a way.
   */
  linked?: CourseWayLink;
  /** For trainers: in how many classes it is switched off (ADR 0559, per class). */
  classesOff?: number;
}

export interface CourseWayLink {
  courseId: string;
  title: string;
  versionNumber: number;
  latestVersionNumber: number;
  available: boolean;
}

/** Where a person continues in a course (ADR 0559): a lesson, and the way and branch point when it is in one. */
export interface CourseNextStep {
  learningObjectId: string;
  wayId?: string;
  branchPointId?: string;
}

/**
 * Where the main path branches (ADR 0559): after a lesson, or at the end of a module when `learningObjectId`
 * is null. A deep dive is voluntary and never counts; a choice asks for `minCount` of its ways (1 when null),
 * and only the ways a person chose or completed count for them.
 */
export interface CourseBranchPoint {
  id: string;
  kind: "deepening" | "choice";
  title: string;
  minCount: number | null;
  position: number;
  anchor: { moduleId: string; learningObjectId: string | null };
  ways: CourseBranchWay[];
  /** Proposed by the course factory, in a draft, until a trainer takes it over or throws it away (ADR 0559). */
  proposed?: true;
}

/** A course with its lessons, settings and the design it shows, as its page and editor read it. */
export interface CourseDetail extends CourseSummary {
  /** The main path, in order. Ways of branch points are not in it (ADR 0559). */
  modules: CourseModule[];
  /** Deep dives and choices off the main path, in order; empty for a linear course. */
  branchPoints?: CourseBranchPoint[];
  /** The design all its lessons show (ADR 0590), where the course is read for showing. */
  design?: CourseDesignView;
}

export interface ApiError {
  error: string;
  message: string;
}

export const UpdateLearningObjectRequest = z.object({
  title: z.string().min(1).max(200).optional(),
  durationSeconds: z
    .number()
    .int()
    .min(0)
    .max(4 * 3600)
    .optional(),
  skillTags: z.array(z.string().min(1).max(64)).max(20).optional(),
  content: z.record(z.string(), z.unknown()).optional(),
});
export type UpdateLearningObjectRequest = z.infer<typeof UpdateLearningObjectRequest>;

/** A course that teaches a language (ADR 0204): the language taught, the one it explains in, and its level. */
/** Before A1 included, for people who start from nothing (ADR 0218). */
export const cefrLevels = ["pre_a1", "A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const CourseLanguage = z.object({
  target: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
  instruction: z.string().regex(/^[a-z]{2}$/),
  level: z.enum(cefrLevels),
});
export type CourseLanguage = z.infer<typeof CourseLanguage>;
export const SetCourseLanguageRequest = z.object({ language: CourseLanguage.nullable() });
export type SetCourseLanguageRequest = z.infer<typeof SetCourseLanguageRequest>;

/** What a course opens for people from a foreign LMS (ADR 0429, point 6); everything off by default. */
export const LmsGuestFunctions = z.object({ tutor: z.boolean(), readAloud: z.boolean() });
export type LmsGuestFunctions = z.infer<typeof LmsGuestFunctions>;
