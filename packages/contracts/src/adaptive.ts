import { z } from "zod";
import type { PublicQuestion } from "./learning";
import type { StaffEstimateState } from "./job-profiles";

export interface Skill {
  id: string;
  key: string;
  name: string;
  prerequisiteIds: string[];
}

export const AddPrerequisiteRequest = z.object({ prerequisiteId: z.uuid() });

export interface SkillMastery {
  skillId: string;
  key: string;
  name: string;
  /** Estimated probability of mastery (BKT). */
  pMastery: number;
  mastered: boolean;
  evidenceCount: number;
  /** When a review is due (FSRS); null before any evidence. */
  dueAt: string | null;
}

export type PathReason = "next" | "review" | "optional";

export interface PathItem {
  learningObjectId: string;
  title: string;
  type: string;
  reason: PathReason;
  /** Short English explanation, e.g. "Builds on Services" or "Review due". */
  detail: string;
  /** The same explanation as a code + values, for clients to show in the learner's language. */
  why?: PathWhy;
  skillKeys: string[];
}

export type PathWhy =
  | { code: "next" }
  | { code: "buildsOn"; skill: string }
  | { code: "progress"; skill: string; percent: number }
  | { code: "review"; skill: string }
  | { code: "optional"; skills: string[] };

export interface CoursePath {
  courseId: string;
  items: PathItem[];
  mastery: SkillMastery[];
}

export interface PlanItem extends PathItem {
  courseId: string;
  courseTitle: string;
}

export interface TodayPlan {
  items: PlanItem[];
}

export interface DiagnosticStep {
  sessionId: string;
  done: boolean;
  question: (PublicQuestion & { skillName: string }) | null;
  /** When done: what placement concluded per skill. */
  placement: { skillKey: string; name: string; result: "known" | "learning" | "skipped" }[];
  progress: { answered: number; remaining: number };
}

export const AnswerDiagnosticRequest = z.object({ optionIds: z.array(z.string()).min(1).max(8) });

export const WatchReport = z.object({
  /** 5-second bucket indexes watched since the last report. */
  buckets: z.array(z.number().int().min(0).max(100_000)).max(2000),
});
export const WATCH_BUCKET_MS = 5000;

export interface CourseAnalytics {
  courseId: string;
  learners: number;
  completionRate: number;
  averageProgress: number;
  funnel: { learningObjectId: string; title: string; type: string; started: number; completed: number }[];
  items: { learningObjectId: string; questionId: string; prompt: string; attempts: number; correctRate: number }[];
  skills: { key: string; name: string; learners: number; averageMastery: number; masteredShare: number }[];
  /** Whether the skills' estimates are shown to staff (ADR 0328); otherwise `skills` is empty. */
  skillEstimates: StaffEstimateState;
  videos: {
    learningObjectId: string;
    title: string;
    durationMs: number;
    viewers: number;
    buckets: { startMs: number; viewers: number }[];
  }[];
  atRisk: {
    userId: string;
    name: string;
    progress: number;
    daysInactive: number;
    completionProbability: number;
    /** English explanations; `why` carries the same as codes for translation. */
    factors: string[];
    why?: RiskFactor[];
  }[];
  /** Deep dives and choices (ADR 0559): per way, how many of the learners started it, finished it and chose it. */
  branches: CourseBranchAnalytics[];
}

export interface CourseBranchAnalytics {
  branchPointId: string;
  kind: "deepening" | "choice";
  title: string;
  minCount: number | null;
  ways: {
    wayId: string;
    title: string;
    /** It shows another course: counted is only what learners did through this course. */
    linked: boolean;
    lessons: number;
    started: number;
    /** Did every lesson of the way. */
    finished: number;
    /** At a choice: chose this way (by hand or by learning in it). */
    chosen: number;
  }[];
}

export interface OrgOverview {
  learners: number;
  activeLearners7d: number;
  completions30d: number;
  courses: number;
  ai: {
    requests30d: number;
    estimatedCost30d: number;
    /** Calls of models nobody keeps a price for: not in the estimate. */
    unpricedRequests30d: number;
    byFeature: { feature: string; requests: number; estimatedCost: number; unpricedRequests: number }[];
    groundedRate: number | null;
    helpfulRate: number | null;
  };
}

export type RiskFactor =
  | { code: "inactive"; days: number }
  | { code: "lowProgress" }
  | { code: "lowScore"; score: number }
  | { code: "failures"; count: number };
