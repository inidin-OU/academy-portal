/** What a block's stages (stages/*.ts) use of the running factory (worker.ts): its services, the model call, the log and the costs. */
import type { KitTask } from "@academy/contracts";
import type { ResearchTools } from "../research.js";
import type { AskRequest, JobRow, KitFactoryDeps } from "./types.js";

export interface FactoryHost {
  readonly deps: KitFactoryDeps;
  /** What the plan, path, research and scout steps use of the factory. */
  readonly tools: ResearchTools;
  /** One model call: the task's model, its cost on the platform's usage and on the job, and the cap first. */
  ask<T>(
    job: JobRow,
    task: KitTask,
    avoid: string | string[] | null,
    req: AskRequest<T>,
  ): Promise<{ value: T; provider: string; model: string }>;
  /** A line in the job's log. */
  note(job: JobRow, stage: string, note: string): Promise<void>;
  /** Costs besides model calls (web search) on the job. */
  spend(job: JobRow, eur: number): Promise<void>;
}
