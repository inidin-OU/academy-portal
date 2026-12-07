import { z } from "zod";
import { KitKey, type KitAuthor } from "./kits";

/**
 * A block's check list (ADR 0505), made before it is written: the units the block has to deliver,
 * each with its key, what it must do, what has to be shown for it and how a checker sees it is done;
 * the checks of the block as a whole; and which section of the explanation has which key. A media
 * unit (a screenshot, a diagram) is for a person to deliver.
 */
export const kitUnitKinds = ["section", "example", "exercise", "question", "media"] as const;
export type KitUnitKind = (typeof kitUnitKinds)[number];
const line = (max: number) => z.string().trim().min(1).max(max);
export const KitChecklistUnit = z.object({
  key: KitKey,
  kind: z.enum(kitUnitKinds),
  title: line(200),
  task: line(1000),
  proofs: z.array(line(300)).max(8).default([]),
  criteria: z.array(line(300)).min(1).max(8),
  competencies: z.array(KitKey).max(12).default([]),
  dependsOn: z.array(KitKey).max(10).default([]),
});
export const KitChecklist = z.object({
  units: z.array(KitChecklistUnit).min(1).max(60),
  whole: z.array(line(300)).max(10).default([]),
  /** The explanation's sections in order, by key and heading (the text keeps only the headings). */
  sections: z
    .array(z.object({ key: KitKey, title: z.string().max(200) }))
    .max(30)
    .default([]),
  /** Made by the writer's model, or taken from a block written before (no model). */
  by: z
    .object({ provider: z.string().max(200), model: z.string().max(200) })
    .nullable()
    .default(null),
});
export type KitChecklist = z.infer<typeof KitChecklist>;

/** A check's result for one unit of a version, one per round (ADR 0505 part 3); `_whole` is the block as a whole. */
export interface KitUnitResultView {
  unit: string;
  check: string;
  status: "passed" | "failed" | "cannot_check" | "unchecked";
  problem: string;
  reason: string;
  fix: string;
  criterion: string;
  round: number;
  by: KitAuthor | null;
  at: string;
}
export type KitChecklistUnit = z.infer<typeof KitChecklistUnit>;

/** A block version's checks as the API shows them (ADR 0228, 0505). */
export interface KitCheckView {
  at: string;
  /** Whether it was made on the version's text as it is now. */
  current: boolean;
  by: KitAuthor | null;
  passed: boolean;
  notes: string;
  results: KitCheckResult[];
  /** A review's earlier rounds on this draft, newest first (ADR 0505). */
  earlier?: Omit<KitCheckView, "current" | "earlier">[];
}

/** One item of a check; a claim's also says what it rests on (ADR 0228). */
export interface KitCheckResult {
  key: string;
  passed: boolean;
  note?: string;
  /** A claim proven by a source (its address), or by the consensus of models. */
  basis?: "source" | "model";
  url?: string;
}

/**
 * What would hold a block's run up, told before it starts (ADR 0505 part 4): a task without a model,
 * a model without a price (its cost can't be counted or capped), or a quorum for statements without a
 * source that the providers set can't reach.
 */
export type KitEstimateIssue =
  | { kind: "task_unconfigured"; task: string; message: string }
  | { kind: "price_missing"; task: string; provider: string; model: string }
  | { kind: "quorum_unreachable"; voters: number; agree: number; available: number };
