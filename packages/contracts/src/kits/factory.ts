/** The block factory (ADR 0181): jobs, steps and what they cost. */
import { z } from "zod";
import { KitLevel } from "./base";
import type { KitEstimateIssue } from "../kit-checks";

// ── The block factory (ADR 0181) ──

/** `write`: a new base version, then its checks; `check`: the checks of an existing draft. */
/** `order`: a person's course on request (ADR 0251). */
export const kitJobKinds = ["write", "check", "plan", "path", "verify", "scout", "translate", "order"] as const;
export type KitJobKind = (typeof kitJobKinds)[number];
export const kitJobStatuses = ["queued", "running", "waiting", "done", "failed", "cancelled"] as const;
export type KitJobStatus = (typeof kitJobStatuses)[number];
/** The factory's tasks, each with the model it picked (report section 12). */
export const kitTasks = [
  "checklist",
  "write",
  "repair",
  "review",
  "claims",
  "security",
  "plan",
  "critique",
  "research",
  "consensus",
  "search_check",
  "tests",
  "translate",
  "adapt",
] as const;
export type KitTask = (typeof kitTasks)[number];

/**
 * What writing one block with its checks and repairs costs about (ADR 0418), with the current
 * models, prices and effort: per task the calls a block takes on average and what they cost, plus
 * the rest (web searches, knowledge providers).
 */
export interface KitBlockEstimate {
  eur: number;
  /** history: from the last finished blocks; defaults: too few yet, the usual calls of a block. */
  basis: "history" | "defaults";
  jobs: number;
  otherEur: number;
  parts: {
    task: KitTask;
    calls: number;
    eur: number | null;
    provider: string;
    model: string;
    effort: "low" | "medium" | "high" | "xhigh" | "max";
  }[];
  /** False when a task has no model or a model no price: the sum leaves it out. */
  complete: boolean;
  /** What would hold a run up, shown before it starts (ADR 0505 part 4); absent in an estimate kept from before. */
  issues?: KitEstimateIssue[];
  /** Longer answers with more effort, against medium: from recorded usage, or the fallback where there is too little. */
  effortFactors: Record<"low" | "medium" | "high" | "xhigh" | "max", { factor: number; from: "usage" | "fallback" }>;
  computedAt: string;
}

export const StartKitJobRequest = z.object({
  kind: z.enum(["write", "check"]).default("write"),
  /** The draft to check (`check` only). */
  versionId: z.uuid().optional(),
  /** Pages of the official documentation to write from and to check against (read under the sites' rules). */
  sourceUrls: z.array(z.url().max(2000)).max(6).default([]),
  /** What the content team wants of the block. */
  notes: z.string().trim().max(2000).default(""),
  /** Euros the job may spend; it waits for approval there. */
  costCap: z.number().min(0).max(20).default(0),
  /** Stop after every step until a person lets it go on or sends the step back. */
  stepwise: z.boolean().default(false),
});

/** Out of the studio's list or back into it (ADR 0226). */
export const ArchiveKitTopicRequest = z.object({ archived: z.boolean() });

/**
 * The next step for many blocks at once (ADR 0226): `write` every block without a version, `check`
 * every block whose newest draft has gaps a check can close; blocks a job works on are left out.
 */
export const StartKitJobsRequest = z.object({
  kind: z.enum(["write", "check"]),
  /** Euros each job may spend. */
  costCap: z.number().min(0).max(20).default(0),
  stepwise: z.boolean().default(false),
});

export const ResumeKitJobRequest = z.object({ costCap: z.number().min(0.1).max(50) });
/** A course design's steps a person can go back to. */
export const kitPlanSteps = ["understand", "objectives", "structure", "didactics", "critique"] as const;
/** A failed, hanging or cancelled job runs its step again, or a design from an earlier step; what earlier steps made stays. */
export const RetryKitJobRequest = z.object({ stage: z.enum(kitPlanSteps).optional() });

/**
 * One check of a course design (ADR 0224), in the order the design is checked: what is asked
 * (understanding), the goal (objectives), the structure, the modules, the didactic frame
 * (didactics), then each module ("module:<key>"). A finding sends its stage back, at most three
 * times (revisions); then a person decides.
 */
export interface KitPlanCheck {
  key: string;
  /** The design's step that makes what it checks. */
  stage: string;
  /** A module's title. */
  title?: string;
  /** decide: waits for a person; accepted: a person took it as it is. */
  status: "pending" | "passed" | "failed" | "decide" | "accepted";
  /** How often it was checked, and how often its stage was revised for it. */
  rounds: number;
  revisions: number;
  score?: number;
  summary?: string;
  strengths: string[];
  /** What is open now; the rules' problems in it; its earlier findings that are fixed. */
  issues: { severity: "high" | "low"; where: string; problem: string; fix: string }[];
  problems: string[];
  fixed: string[];
  by?: string;
  /** What it judged: kept while unchanged. */
  hash?: string;
  /** Everything that happened to it, oldest first (ADR 0226), also from before its stage was planned anew. */
  history?: KitPlanCheckEvent[];
}

/** One entry of a check's history: a check and its result, a revision for it, a person's decision, a new start. */
export type KitPlanCheckEvent =
  | {
      at: string;
      kind: "checked";
      round: number;
      status: "passed" | "failed";
      score: number;
      high: number;
      low: number;
      rules: number;
      fixed: number;
      by: string;
    }
  | { at: string; kind: "revised"; revision: number }
  | { at: string; kind: "decide"; revisions: number }
  | { at: string; kind: "accepted" }
  | { at: string; kind: "returned" }
  /** Its stage, or an earlier one, was planned anew: the check starts over. */
  | { at: string; kind: "reset"; from: string };

export interface KitJobView {
  id: string;
  topicId: string;
  /** None for a plan or path job. */
  blockKey: string | null;
  /** The project a path job plans (ADR 0196). */
  projectKey: string | null;
  versionId: string | null;
  kind: KitJobKind;
  status: KitJobStatus;
  stepwise: boolean;
  /** Why a waiting job waits: its cost cap, or a step to approve. */
  waitReason: "cost" | "step" | null;
  /** The last step's result, for a person to approve or send back. */
  output: { stage: string; returnTo: string; data: unknown } | null;
  stage: string | null;
  error: string | null;
  /** Failed attempts at the current step; at `maxAttempts` the job fails. */
  attempts: number;
  maxAttempts: number;
  /** When a job that failed an attempt tries again. */
  retryAt: string | null;
  /** Due for minutes and no worker took it, or its worker stopped mid-step: it hangs. */
  stuck: boolean;
  /** The last time the job changed. */
  updatedAt: string;
  costEur: number;
  costCap: number;
  /** The model each task used, its calls and cost. */
  models: Partial<Record<KitTask, { provider: string; model: string; calls: number; costEur: number }>>;
  log: { at: string; stage: string; note: string }[];
  /** A design's checks, stage by stage (ADR 0224), each with its history (ADR 0226); empty for other jobs. */
  checks: KitPlanCheck[];
  /** What a design job was asked (ADR 0226); null for other jobs. */
  brief: { goal: string; audience: string; targetLevel: KitLevel; hours: number; notes: string } | null;
  createdAt: string;
  finishedAt: string | null;
}
