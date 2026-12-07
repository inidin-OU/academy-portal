import { z } from "zod";

/** Publishing a course (again): a new version when it changed, optionally with training again (ADR 0040). */
export const PublishCourseRequest = z
  .object({
    changeNote: z.string().trim().max(2000).default(""),
    /** The change needs everyone with a valid round of a required training for this course to train again. */
    retrain: z.boolean().default(false),
    /** Days for that new round; the requirement's own due days when not given. */
    retrainDueDays: z.number().int().min(1).max(730).nullable().default(null),
  })
  .strict();
export type PublishCourseRequest = z.input<typeof PublishCourseRequest>;

export interface CourseVersionView {
  number: number;
  publishedAt: string;
  publishedBy: { id: string; name: string } | null;
  changeNote: string;
  retrain: boolean;
  retrainDueDays: number | null;
  /** Made when someone learned changed content before it was published again. */
  automatic: boolean;
  /** Made when versions were introduced, from the content at that moment. */
  backfilled: boolean;
}

/** What the course held at a version: what was learned for a round completed with it. */
export interface CourseVersionDetail extends CourseVersionView {
  snapshot: {
    title: string;
    summary: string;
    modules: {
      id: string;
      title: string;
      position: number;
      learningObjects: {
        id: string;
        type: string;
        title: string;
        position: number;
        durationSeconds: number;
        skillTags: string[];
        content: unknown;
      }[];
    }[];
  };
}

/** A SCORM 1.2 package imported into a SCORM item (ADR 0041). */
export interface ScormPackageView {
  id: string;
  title: string;
  /** Not every picture, sound or film inside could be read for Content Credentials (ADR 0320). */
  aiCheckIncomplete?: true;
  scos: { identifier: string; title: string }[];
  fileCount: number;
  bytes: number;
}

export interface ScormAttemptView {
  id: string;
  sco: string;
  lessonStatus: "passed" | "completed" | "failed" | "incomplete" | "browsed" | "not attempted";
  score: { raw: number; min: number | null; max: number | null } | null;
  totalSeconds: number;
  updatedAt: string;
  completedAt: string | null;
}

/** What the learning player needs to start a unit: the content host's page and the attempt's values. */
export interface ScormLaunch {
  attemptId: string;
  /** Sent back with every commit; ties the frame's messages to this attempt. */
  capability: string;
  contentOrigin: string;
  launchUrl: string;
  cmi: Record<string, string>;
  scos: { identifier: string; title: string }[];
  sco: string;
}

/** Programmes (ADR 0042): blocks of courses, required or elective, optionally unlocked in order. */
export const CreateProgramRequest = z
  .object({ title: z.string().trim().min(1).max(200), summary: z.string().trim().max(2000).default("") })
  .strict();
export type CreateProgramRequest = z.input<typeof CreateProgramRequest>;

export const ProgramBlockInput = z
  .object({
    title: z.string().trim().max(200).default(""),
    kind: z.enum(["required", "elective"]),
    /** How many of its courses are needed; all (required) or one (elective) when null. */
    minCount: z.number().int().min(1).max(50).nullable().default(null),
    /** Open only once the block before is done. */
    locked: z.boolean().default(false),
    courseIds: z.array(z.uuid()).min(1).max(50),
  })
  .strict()
  .refine((b) => b.minCount === null || b.minCount <= new Set(b.courseIds).size, {
    message: "minCount is more than the block's courses",
    path: ["minCount"],
  });
export const SaveProgramBlocksRequest = z.object({ blocks: z.array(ProgramBlockInput).max(20) }).strict();
export type SaveProgramBlocksRequest = z.input<typeof SaveProgramBlocksRequest>;

export interface ProgramBlockView {
  id: string;
  title: string;
  kind: "required" | "elective";
  minCount: number | null;
  locked: boolean;
  courses: { id: string; title: string; status: "draft" | "published" | "archived" }[];
}

export interface ProgramView {
  id: string;
  title: string;
  summary: string;
  status: "draft" | "published" | "archived";
  blocks: ProgramBlockView[];
}

/** Where a person stands in a programme: each block, whether it is done and open, and each course. */
export interface ProgramProgress {
  done: boolean;
  blocks: {
    id: string;
    done: boolean;
    open: boolean;
    needed: number;
    courses: { id: string; completedAt: string | null }[];
  }[];
}
