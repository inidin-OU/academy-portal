import type { KitBlockEstimate, KitEstimateIssue } from "@academy/contracts";
import type { I18n } from "@/lib/i18n";

const euro = (n: number) => `${n.toFixed(2)} €`;

/** One thing that would hold a run up (ADR 0505 part 4), as a person reads it. */
function issueText(t: I18n["t"], issue: KitEstimateIssue): string {
  switch (issue.kind) {
    case "task_unconfigured":
      return t("kits.next.issue.task_unconfigured", { task: issue.task });
    case "price_missing":
      return t("kits.next.issue.price_missing", { task: issue.task, provider: issue.provider, model: issue.model });
    case "quorum_unreachable":
      return t("kits.next.issue.quorum_unreachable", { available: issue.available, agree: issue.agree });
  }
}

/**
 * What writing `count` blocks costs about with the current models and effort (ADR 0418), and what
 * would hold the run up, told before it starts (ADR 0505 part 4): a task without a model, a model
 * without a price, a quorum the providers set can't reach. Null when there is nothing to say.
 */
export function estimateLine(t: I18n["t"], estimate: KitBlockEstimate | null, count: number): string | null {
  if (!estimate) return null;
  const cost =
    estimate.eur > 0
      ? t(estimate.basis === "history" ? "kits.next.writeEstimate" : "kits.next.writeEstimateRough", {
          block: euro(estimate.eur),
          total: euro(estimate.eur * count),
          count,
        })
      : null;
  const issues = estimate.issues?.length
    ? t("kits.next.issuesBefore", { issues: estimate.issues.map((i) => issueText(t, i)).join("; ") })
    : null;
  return [cost, issues].filter(Boolean).join(" ") || null;
}
