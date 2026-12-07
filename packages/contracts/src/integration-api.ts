import { z } from "zod";
import { Locale } from "./languages";
import { EmploymentFields } from "./management";
import { ClassAccess, ClassRole } from "./classes";
import { CreateRequirementRequest, TrainingKind } from "./teams";
import { courseLevels, courseSizes, TopicDomain } from "./commons";

export const integrationScopes = [
  "people:read",
  "people:write",
  "courses:read",
  "enrollments:write",
  "training:read",
  "certificates:read",
  "teams:read",
  "teams:write",
  "webhooks:read",
  "webhooks:write",
  "classes:read",
  "classes:write",
  "programs:read",
  "requirements:read",
  "requirements:write",
  "live:read",
  "live:write",
  "mentoring:write",
  "course-runs:read",
  "course-runs:write",
  "courses:write",
] as const;
export const IntegrationScope = z.enum(integrationScopes);
export const MachineClientInput = z.object({
  name: z.string().trim().min(1).max(100),
  scopes: z.array(IntegrationScope).min(1).max(integrationScopes.length),
});
export const MachineClientView = z.object({
  id: z.uuid(),
  name: z.string(),
  scopes: z.array(IntegrationScope),
  createdAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type MachineClientView = z.infer<typeof MachineClientView>;
export const IntegrationPage = z.object({
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const IntegrationPerson = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.enum(["active", "inactive"]),
  department: z.string().nullable(),
  managerId: z.uuid().nullable(),
  /** The id the HR system knows the person by. */
  employeeNumber: z.string().nullable(),
  /** When the person first signed in; null while the invitation is open. */
  joinedAt: z.iso.datetime().nullable(),
});
/** Finds people by email address or by the HR system's id instead of paging through all. */
export const IntegrationPeopleQuery = IntegrationPage.extend({
  email: z.email().max(320).optional(),
  employeeNumber: z.string().trim().min(1).max(100).optional(),
});
export const IntegrationCourse = z.object({ id: z.uuid(), title: z.string(), status: z.string() });
/** Finds courses by their title (whole, any case) instead of paging through all. */
export const IntegrationCourseQuery = IntegrationPage.extend({ title: z.string().trim().min(1).max(200).optional() });
/** Find or create: the course with this title, or a new draft of it by a trainer. */
export const IntegrationCourseUpsert = z
  .object({
    title: z.string().trim().min(2).max(200),
    summary: z.string().max(2000).default(""),
    /** The trainer who authors a new course (id or email); not needed when it exists. */
    trainerId: z.uuid().optional(),
    trainerEmail: z.email().max(320).optional(),
  })
  .strict();
export type IntegrationCourseUpsert = z.input<typeof IntegrationCourseUpsert>;
export const IntegrationCourseResult = z.object({ course: IntegrationCourse, created: z.boolean() });
export const IntegrationTraining = z.object({
  id: z.uuid(),
  personId: z.uuid(),
  courseId: z.uuid(),
  teamId: z.uuid(),
  status: z.string(),
  dueAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  validUntil: z.iso.datetime().nullable(),
});
export const IntegrationCertificate = z.object({
  id: z.uuid(),
  personId: z.uuid(),
  courseId: z.uuid(),
  recordId: z.uuid().nullable(),
  issuedAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
});
export const IntegrationTeam = z.object({
  id: z.uuid(),
  name: z.string(),
  source: z.string(),
  grantsRole: z.string().nullable(),
});

/**
 * Creates a person or changes their employment fields, found by email (ADR 0067). Name and email
 * are set when the person is created; fields the HR system leads are refused when they differ.
 */
export const IntegrationPersonUpsert = EmploymentFields.partial()
  .extend({
    email: z.email().max(320),
    name: z.string().trim().min(1).max(200).optional(),
    /** Instead of managerId: the manager's email address in the organisation. */
    managerEmail: z.email().max(320).nullable().optional(),
    /** Send the invitation email when the person is created. */
    invite: z.boolean().default(false),
  })
  .strict();
export type IntegrationPersonUpsert = z.input<typeof IntegrationPersonUpsert>;
export const IntegrationPersonResult = z.object({
  person: IntegrationPerson,
  created: z.boolean(),
  invitation: z.enum(["sent", "failed"]).nullable(),
});

export const IntegrationEnrollmentRequest = z
  .object({
    personId: z.uuid(),
    courseId: z.uuid(),
    dueAt: z.iso.datetime().nullable().optional(),
  })
  .strict();
export type IntegrationEnrollmentRequest = z.input<typeof IntegrationEnrollmentRequest>;
export const IntegrationEnrollment = z.object({
  personId: z.uuid(),
  courseId: z.uuid(),
  status: z.enum(["active", "revoked"]),
  dueAt: z.iso.datetime().nullable(),
  created: z.boolean(),
});
export const IntegrationTeamMember = z.object({ teamId: z.uuid(), personId: z.uuid(), changed: z.boolean() });

// ── Onboarding: invitations, classes, programmes, required trainings, live sessions, mentoring ──

export const IntegrationInvitation = z.object({ personId: z.uuid(), invitation: z.enum(["sent", "failed"]) });
export const IntegrationPersonStatus = z.object({ person: IntegrationPerson, changed: z.boolean() });

export const IntegrationClass = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  access: ClassAccess,
  courseId: z.uuid().nullable(),
  learners: z.number().int(),
  teachers: z.number().int(),
  createdAt: z.iso.datetime(),
});
/** A class for a group of people (a starting cohort, a department); public classes are made in the academy. */
export const IntegrationClassCreate = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000).default(""),
    access: ClassAccess.exclude(["public"]).default("internal"),
  })
  .strict();
export type IntegrationClassCreate = z.input<typeof IntegrationClassCreate>;
export const IntegrationClassMemberRequest = z.object({ role: ClassRole.default("learner") }).strict();
export const IntegrationClassMember = z.object({
  classId: z.uuid(),
  personId: z.uuid(),
  role: ClassRole.nullable(),
  changed: z.boolean(),
});
export const IntegrationClassCourseRequest = z
  .object({ courseId: z.uuid(), dueAt: z.iso.datetime({ offset: true }).nullable().optional() })
  .strict();
export const IntegrationClassCourse = z.object({
  classId: z.uuid(),
  courseId: z.uuid(),
  dueAt: z.iso.datetime().nullable(),
  created: z.boolean(),
});

/** A programme: courses in blocks (ADR 0042). It is assigned like a course, through enrollments. */
export const IntegrationProgram = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.string(),
  courseIds: z.array(z.uuid()),
});

/** A required or recommended training of a team: everyone in the team gets rounds of it. */
export const IntegrationRequirement = z.object({
  id: z.uuid(),
  teamId: z.uuid(),
  courseId: z.uuid(),
  kind: TrainingKind,
  dueDays: z.number().int(),
  recurMonths: z.number().int().nullable(),
  renewDays: z.number().int(),
  createdAt: z.iso.datetime(),
});
export const IntegrationRequirementQuery = IntegrationPage.extend({ teamId: z.uuid().optional() });
export const IntegrationRequirementCreate = CreateRequirementRequest.extend({ teamId: z.uuid() }).strict();
export type IntegrationRequirementCreate = z.input<typeof IntegrationRequirementCreate>;

export const IntegrationLiveSession = z.object({
  id: z.uuid(),
  title: z.string(),
  courseId: z.uuid().nullable(),
  status: z.string(),
  scheduledStart: z.iso.datetime(),
  durationMinutes: z.number().int().nullable(),
  visibility: z.string(),
  capacity: z.number().int().nullable(),
  registrations: z.number().int(),
});
export const IntegrationLiveQuery = IntegrationPage.extend({ from: z.iso.datetime({ offset: true }).optional() });
export const IntegrationAttendee = z.object({ sessionId: z.uuid(), personId: z.uuid(), changed: z.boolean() });

export const IntegrationMentoringRequest = z.object({ mentorId: z.uuid(), menteeId: z.uuid() }).strict();
export const IntegrationMentoring = z.object({
  workspaceId: z.uuid(),
  mentorId: z.uuid(),
  menteeId: z.uuid(),
  created: z.boolean(),
});

// ── Courses on request: the organisation's course studio, with its budgets ──

/**
 * A course the course factory writes for the organisation (ADR 0160, 0161), on behalf of one of its
 * trainers: the run reads the organisation's knowledge as they may, and they find it in the course
 * studio. Its budget never goes above the organisation's caps; past them it waits for an administrator.
 */
export const IntegrationCourseRunRequest = z
  .object({
    /** The trainer the course is made for (id or email). */
    trainerId: z.uuid().optional(),
    trainerEmail: z.email().max(320).optional(),
    title: z.string().trim().min(3).max(200),
    language: Locale.default("de"),
    audience: z.string().trim().min(2).max(300).default("all staff"),
    domain: TopicDomain.default("general"),
    level: z.enum(courseLevels).default("beginner"),
    size: z.enum(courseSizes).default("medium"),
    /** What the course must cover, in the trainer's words. */
    notes: z.string().trim().max(2000).optional(),
    /** Pages to start from, besides the organisation's knowledge sources. */
    seeds: z.array(z.url().max(2000)).max(30).default([]),
    /** Wait after the learning objectives until a trainer approves them in the course studio. */
    approveObjectives: z.boolean().default(false),
    /** At most the organisation's cost cap per course (the default). */
    costCap: z.number().min(0.05).max(100).optional(),
    /** At most the organisation's hard cap per course (the default). */
    hardCap: z.number().min(0.05).max(100).optional(),
  })
  .strict()
  .refine((v) => !!v.trainerId !== !!v.trainerEmail, "give trainerId or trainerEmail");
export type IntegrationCourseRunRequest = z.input<typeof IntegrationCourseRunRequest>;

export const IntegrationCourseRun = z.object({
  id: z.uuid(),
  title: z.string(),
  language: z.string().nullable(),
  trainerId: z.uuid().nullable(),
  status: z.enum(["queued", "running", "waiting", "done", "failed", "cancelled"]),
  stage: z.string().nullable(),
  /** What a waiting run waits for: its learning objectives (a trainer), more budget or an estimate above its caps (an administrator), its sources. */
  waitReason: z.enum(["objectives", "cost", "estimate", "sources"]).nullable(),
  costEur: z.number(),
  costCapEur: z.number().nullable(),
  hardCapEur: z.number().nullable(),
  /** The course, once written: a draft until published. */
  courseId: z.uuid().nullable(),
  courseStatus: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type IntegrationCourseRun = z.infer<typeof IntegrationCourseRun>;
