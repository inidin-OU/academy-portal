import type { KitBlockEstimate, KitEstimateIssue, KitTask } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { readConsensus } from "./consensus-setting.js";
import type { KitModelPicker } from "./models.js";

/**
 * What would hold a block's run up, found before it starts (ADR 0505 part 4) and shown with the
 * estimate: a task without a model, a model without a price (its cost can't be counted, so the cap
 * can't hold it), and a quorum for statements without a source that the providers set for "third
 * review" can't reach (every such statement would stay open for a person).
 */

/** How many voters a statement without a source can have: providers of "third review" other than the writer's, asked as the job asks them. */
export async function reachableVoters(
  pick: KitModelPicker,
  tenantId: string | null,
  writer: string | null,
  max: number,
): Promise<number> {
  const voters: string[] = [];
  for (let i = 0; i < max; i++) {
    try {
      voters.push((await pick("consensus", [...(writer ? [writer] : []), ...voters], tenantId)).provider);
    } catch {
      break;
    }
  }
  return voters.length;
}

/** The issues of a scope's set-up, from the estimate's parts and the tasks it couldn't pick a model for. */
export async function estimateIssues(
  sql: Sql,
  pick: KitModelPicker,
  scope: { tenantId: string | null; writer: string | null },
  parts: KitBlockEstimate["parts"],
  unset: readonly { task: KitTask; message: string }[],
): Promise<KitEstimateIssue[]> {
  const issues: KitEstimateIssue[] = [
    ...unset.map((u) => ({ kind: "task_unconfigured" as const, task: u.task, message: u.message.slice(0, 300) })),
    ...parts
      .filter((p) => p.eur === null)
      .map((p) => ({ kind: "price_missing" as const, task: p.task, provider: p.provider, model: p.model })),
  ];
  const setting = await readConsensus(sql);
  const available = await reachableVoters(pick, scope.tenantId, scope.writer, setting.voters);
  if (available < setting.agree)
    issues.push({ kind: "quorum_unreachable", voters: setting.voters, agree: setting.agree, available });
  return issues;
}

/** An error's message, for an issue. */
export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
