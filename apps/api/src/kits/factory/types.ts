/** The factory's jobs, their state and limits, and what the factory is given (ADR 0181). */
import type { AiEffort, KitChecklist, KitJobKind, KitJobStatus, KitTask, KitWorkPath } from "@academy/contracts";
import { z } from "zod";
import type { RequestEffort } from "../../ai/provider.js";
import type { Sql } from "../../db/client.js";
import type { Sandbox } from "../../labs/sandbox.js";
import type { ConsensusSetting } from "../consensus-setting.js";
import type { GivenPage } from "../given.js";
import type { KitModelPicker } from "../models.js";
import type { OrderState } from "../order.js";
import type { PathStage, PathState } from "../path.js";
import type { PlanStage, PlanState } from "../planner.js";
import type { ResearchDeps } from "../research.js";
import type { KitDeepL, TranslateState } from "../translate.js";
import type { BlockPart } from "../writer-body.js";

export const MAX_ATTEMPTS = 3;
/** Due this long without a worker taking it: the job hangs (the worker polls every few seconds). */
export const STUCK_AFTER = "5 minutes";
export const SOURCE_CHARS = 30_000;
export const RUN_TIMEOUT_MS = 15_000;
/**
 * How long one model call may take in all (ADR 0545): a long design writes for minutes, so ten; a
 * model that hangs is caught sooner by the platform's silence limit for streamed answers (ADR 0544).
 */
export const CALL_TIMEOUT_MS = 10 * 60_000;
/** How long a job waits when no model has credit left before it tries again: time for the platform team to top an account up. */
export const CREDIT_WAIT = "15 minutes";
/** How long the recorded usage the estimates learn from is kept in memory per scope. */
export const STATS_MS = 10 * 60_000;

export type BlockStage =
  "sources" | "checklist" | "write" | "units" | "originality" | "run" | "review" | "claims" | "security" | "repair";
export type Stage =
  | BlockStage
  | PlanStage
  | PathStage
  | "verify"
  | "scout"
  | "collect"
  | "blocks"
  | "texts"
  | "design"
  | "writing"
  | "compose";

export interface JobState extends PlanState, PathState {
  /** An order job's (ADR 0251). */
  order?: OrderState["order"];
  sourceUrls?: string[];
  notes?: string;
  /** Pages read, by address (cut to SOURCE_CHARS); null when one couldn't be read. */
  sources?: Record<string, { title: string | null; text: string } | null>;
  /** Repair calls so far; the job has a bound of its own (ADR 0505 part 4). */
  repairs?: number;
  /** Repairs per unit (ADR 0505 part 4): a unit's draft and two corrections are its three rounds. */
  unitRepairs?: Record<string, number>;
  /** Each repair's text before it and the parts it changed: a passed check whose parts stayed is carried over. */
  edits?: { from: string; parts: BlockPart[] }[];
  reviews?: number;
  /** The block's parts a repair changed since the last review (ADR 0414): the next round looks at those. */
  changed?: BlockPart[];
  /** What the repair has to fix, and where the job goes on after it. */
  fix?: { from: Stage; findings: string[]; units?: string[] };
  /** The pages a person gave the topic (ADR 0230), found once per job. */
  given?: GivenPage[];
  /** Addresses of the organisation's own material this job read, which its course may quote (ADR 0402). */
  own?: string[];
  /** What a person said when sending the last step back; the step that runs again reads it. */
  feedback?: string;
  /** What the step just done shows for approval (step mode); taken off when the job stops there. */
  output?: unknown;
  /** A translation job (ADR 0241): the language and how far it got. */
  translate?: TranslateState;
  /** The check list made before writing (ADR 0505), until the version keeps it. */
  checklist?: KitChecklist;
}

export interface JobRow {
  id: string;
  topicId: string;
  /** The topic's owner and work path (ADR 0245): null, the platform's. */
  tenantId: string | null;
  workPath: KitWorkPath;
  /** None for a plan job. */
  blockId: string | null;
  blockKey: string | null;
  versionId: string | null;
  kind: KitJobKind;
  status: KitJobStatus;
  stage: Stage | null;
  state: JobState;
  stepwise: boolean;
  costEur: string;
  costCapEur: string;
  attempts: number;
  /** The request that started the job, for its log lines (ADR 0667); none for one the worker or the console started. */
  requestId?: string | null;
}

/** What a job's steps use of the factory. */
export interface JobTools {
  sql: Sql;
  ask: <T>(
    job: JobRow,
    task: KitTask,
    avoid: string | string[] | null,
    req: AskRequest<T>,
  ) => Promise<{ value: T; provider: string; model: string }>;
  note: (job: JobRow, stage: string, note: string) => Promise<void>;
}

/** One call of the factory: what the model is told and asked; `effort` over the task's own, `stable` what stays the same over the job's calls (ADR 0414). */
export interface AskRequest<T> {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  effort?: RequestEffort;
  stable?: string;
}

export interface KitFactoryDeps extends ResearchDeps {
  /** True shortly before a maintenance lock (ADR 0284): no run that hasn't begun (nothing in its log yet) starts now; it starts after the maintenance. */
  holdNew?: () => Promise<boolean>;
  sql: Sql;
  /** Where a person's course from an order goes on the platform: its own academy (ADR 0251). */
  academy?: () => Promise<{ tenantId: string; authorId: string }>;
  pick: KitModelPicker;
  sandbox: Sandbox | null;
  /** The DeepL of a translation job's topic: the organisation's own, or the platform's for its topics (ADR 0266). */
  deepl?: KitDeepL;
  log: { info?: (o: object, m: string) => void; error: (o: object, m: string) => void };
  pollMs?: number;
  /** How many jobs run at once on this node, read live (ADR 0397); one when not given. */
  workers?: () => Promise<number>;
  /** How a statement without a source is proven (ADR 0420); the platform's setting when not given. */
  consensus?: () => Promise<ConsensusSetting>;
  /** The effort where neither the task nor its model sets one (AI_EFFORT), for the estimates (ADR 0418). */
  defaultEffort?: AiEffort;
}

export type Ctx = Awaited<ReturnType<typeof import("./stages/common.js").context>>;
