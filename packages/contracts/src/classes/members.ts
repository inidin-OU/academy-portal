/** Classes and their members, bulk invitations, and one student at a glance for the organisation's staff. */
import { z } from "zod";
import { Locale, Roles, type AuthResponse } from "../api";
import type { BadgeKind } from "../enterprise";
import type { DueOn } from "../course-assignments";

// ── Classes ───────────────────────────────────────────────────────────────

/**
 * internal: the organisation's own people; public: free learners too (join, or enrol in its course);
 * private: invited people only.
 */
export const ClassAccess = z.enum(["internal", "public", "private"]);
/** A class's access setting, as parsed. */
export type ClassAccess = z.infer<typeof ClassAccess>;

/** A new class: its name, description, access and (public classes) its course. */
export const CreateClassRequest = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(""),
  access: ClassAccess.default("internal"),
  /** Public classes only: enrolling in this course puts the learner in the class. */
  courseId: z.uuid().nullable().default(null),
});
/** The new class, as parsed with its defaults. */
export type CreateClassRequest = z.infer<typeof CreateClassRequest>;

/** Changes to a class: only the fields given change. */
export const UpdateClassRequest = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
  access: ClassAccess.optional(),
  courseId: z.uuid().nullable().optional(),
});

/** What a member is in a class: a learner or a teacher. */
export const ClassRole = z.enum(["learner", "teacher"]);
/** A member's role in a class, as parsed. */
export type ClassRole = z.infer<typeof ClassRole>;

/** Adds people to a class, all in the same role. */
export const AddClassMembersRequest = z.object({
  userIds: z.array(z.uuid()).min(1).max(1000),
  role: ClassRole.default("learner"),
});

/** A class in the organisation's list, with its counts. */
export interface ClassSummary {
  id: string;
  name: string;
  description: string;
  access: ClassAccess;
  courseId: string | null;
  courseTitle: string | null;
  /** The class's Creative Space room, when one is open. */
  creativeSpaceId: string | null;
  learners: number;
  teachers: number;
  courses: number;
  createdAt: string;
}

/** A person in a class, as the class's managers see them. */
export interface ClassMember {
  userId: string;
  name: string;
  email: string;
  role: ClassRole;
  lastSignInAt: string | null;
}

/** dueOn: the deadline as a date, until 24:00 of that day in each learner's zone; dueAt is null then. */
export interface ClassCourse extends DueOn {
  courseId: string;
  title: string;
  dueAt: string | null;
}

/** A class with its members and the courses assigned to it. */
export interface ClassDetail extends ClassSummary {
  members: ClassMember[];
  assignments: ClassCourse[];
}

/** A class I belong to, as a member sees it. */
export interface MyClassSummary {
  id: string;
  name: string;
  description: string;
  access: ClassAccess;
  creativeSpaceId: string | null;
  myRole: ClassRole;
  learners: number;
  courses: number;
  /** Names of the class's teachers. */
  teachers: string[];
}

/** Someone in my class: name and picture only. */
export interface MyClassmate {
  userId: string;
  name: string;
  avatarUrl: string | null;
  me: boolean;
}

/** A course of my class, with my own progress and deadline. */
export interface MyClassCourse extends DueOn {
  courseId: string;
  title: string;
  /** When it is due for me: an instant, or 24:00 of dueOn in my zone. */
  dueAt: string | null;
  /** My own progress. */
  percent: number;
  completedAt: string | null;
  overdue: boolean;
}

/** A public class of my organisation I can join. */
export interface OpenClass {
  id: string;
  name: string;
  description: string;
  teachers: string[];
  learners: number;
  courseTitle: string | null;
}

/** My class as a member sees it: the people in it and its courses. */
export interface MyClassDetail {
  id: string;
  name: string;
  description: string;
  access: ClassAccess;
  creativeSpaceId: string | null;
  myRole: ClassRole;
  teachers: MyClassmate[];
  learners: MyClassmate[];
  courses: MyClassCourse[];
}

/** Learners × assigned courses: percent complete, and whether it's late. */
export interface ClassProgress {
  courses: ClassCourse[];
  rows: {
    userId: string;
    name: string;
    email: string;
    lastActiveAt: string | null;
    cells: { courseId: string; percent: number; completedAt: string | null; overdue: boolean }[];
  }[];
}

// ── Bulk invitations ──────────────────────────────────────────────────────

/** One person to invite, checked after the uploaded row was read. */
export const BulkInviteRow = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim(),
  roles: Roles.default(["student"]),
});

/** A list of people to invite at once, optionally into a class; a dry run only reports. */
export const BulkInviteRequest = z.object({
  /**
   * ageGroup and status (ADR 0216) as their keys (14_15, apprentice, ...); without them the person is
   * asked at the first sign-in.
   */
  rows: z
    .array(
      z.object({
        name: z.string().max(200),
        email: z.string().max(320),
        role: z.string().max(120).optional(),
        ageGroup: z.string().max(20).optional(),
        status: z.string().max(40).optional(),
      }),
    )
    .min(1)
    .max(2000),
  classId: z.uuid().optional(),
  locale: Locale.optional(),
  /** true: only check and report what would happen. */
  dryRun: z.boolean().default(true),
});
/** The bulk invitation, as parsed with its defaults. */
export type BulkInviteRequest = z.infer<typeof BulkInviteRequest>;

/** What a bulk invitation did (or would do) with each row, and the totals. */
export interface BulkInviteResult {
  rows: {
    line: number;
    name: string;
    email: string;
    outcome: "invite" | "invited" | "existing" | "added_to_class" | "invalid" | "duplicate" | "mail_failed";
    problem?: string;
    /** The age group and status given for the person (ADR 0216); `minor`: under 18, shown plainly in the preview. */
    ageGroup?: import("../age.js").AgeGroup;
    engagement?: import("../age.js").EngagementKind;
    minor?: boolean;
  }[];
  summary: { invite: number; existing: number; invalid: number };
}

// ── One student at a glance ───────────────────────────────────────────────

/** One student at a glance: classes, courses, quizzes and badges. */
export interface StudentOverview {
  user: AuthResponse["user"] & { status: "invited" | "active" | "erased"; lastSignInAt: string | null };
  classes: { id: string; name: string; role: ClassRole }[];
  courses: {
    courseId: string;
    title: string;
    percent: number;
    completedAt: string | null;
    dueAt: string | null;
    overdue: boolean;
    lastActivityAt: string | null;
    via: "organisation" | "class" | "assigned" | "registration" | "purchase";
  }[];
  quizzes: {
    learningObjectId: string;
    title: string;
    courseTitle: string;
    bestScore: number;
    attempts: number;
    lastAt: string;
  }[];
  badges: { id: string; name: string; kind: BadgeKind; issuedAt: string; revoked: boolean }[];
  lastActivityAt: string | null;
}
