/** The factory's jobs: their steps, status, errors, and a job's card with its actions. */
import { ErrorText } from "@/components/ui";
import { type FormatAt, type MessageKey, useI18n } from "@/lib/i18n";
import { jobErrorKind } from "@/lib/kit-job-errors";
import { useErrorText } from "@/lib/use-error-text";
import { type KitJobView, kitPlanSteps } from "@academy/contracts";
import { useState } from "react";
import { euro } from "./common";
import { Panel } from "./design";
import { PATH_STEPS } from "./paths";
import {
  JobCostCap,
  JobFacts,
  JobHead,
  JobLog,
  JobModels,
  JobRestart,
  JobStepToApprove,
  type JobCardState,
} from "./job-parts";
import { waitsForCredit } from "./job-credit";
export { waitsForCredit } from "./job-credit";

const PLAN_STEPS = ["understand", "objectives", "structure", "didactics", "critique", "apply"] as const;
const BLOCK_STEPS = ["sources", "write", "originality", "run", "review", "claims", "security"] as const;
const VERIFY_STEPS = ["verify"] as const;
const SCOUT_STEPS = ["scout"] as const;
const TRANSLATE_STEPS = ["collect", "blocks", "texts"] as const;
/** A person's course on request (ADR 0251). */
const ORDER_STEPS = ["design", "writing", "compose"] as const;

/** Where a stage sits on the step bar: revising belongs to the critique, a repair to the writing, the end after the last step. */
function stepAt(steps: readonly string[], stage: string | null | undefined): number {
  if (!stage || stage === "finish") return steps.length;
  if (stage === "revise") return steps.indexOf("critique");
  if (stage === "repair") return steps.indexOf("write");
  const i = steps.indexOf(stage);
  return i < 0 ? steps.length : i;
}

type StepState = "done" | "now" | "approve" | "trouble" | "todo";
const STEP_CLASS: Record<StepState, string> = {
  done: "border-green-200 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300",
  now: "border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-950/40 dark:text-brand-200",
  approve: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200",
  trouble: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300",
  todo: "border-slate-200 text-slate-500 dark:border-slate-800",
};
const STEP_MARK: Record<StepState, string> = { done: "✓", now: "…", approve: "?", trouble: "!", todo: "" };

/** The job's steps in order: done, the one it works on (or waits at), and those to come. */
function StepBar({ job }: { job: KitJobView }) {
  const { t } = useI18n();
  const steps =
    job.kind === "plan"
      ? PLAN_STEPS
      : job.kind === "path"
        ? PATH_STEPS
        : job.kind === "verify"
          ? VERIFY_STEPS
          : job.kind === "scout"
            ? SCOUT_STEPS
            : job.kind === "translate"
              ? TRANSLATE_STEPS
              : job.kind === "order"
                ? ORDER_STEPS
                : BLOCK_STEPS;
  const at = stepAt(steps, job.status === "waiting" && job.output ? job.output.stage : job.stage);
  const trouble = job.status === "failed" || job.status === "cancelled" || job.stuck || job.retryAt !== null;
  const state = (i: number): StepState => {
    if (job.status === "done" || i < at) return "done";
    if (i > at) return "todo";
    if (trouble) return "trouble";
    return job.status === "waiting" ? "approve" : "now";
  };
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label={t("kits.jobs.progress")}>
      {steps.map((s, i) => (
        <li
          key={s}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${STEP_CLASS[state(i)]}`}
          aria-current={i === at ? "step" : undefined}
        >
          <span className="tabular-nums">{STEP_MARK[state(i)] || i + 1}</span>
          {t(`kits.stages.${s}` as MessageKey)}
        </li>
      ))}
    </ol>
  );
}

const clock = (f: FormatAt, iso: string) => f(iso, { hour: "2-digit", minute: "2-digit" });

/**
 * The models an error names, as the factory writes them ("model: reason", several joined by " · "):
 * the ones cut off at their output limit, or those out of credit.
 */
function modelsIn(error: string, credit: boolean): string[] {
  const list = credit
    ? error.replace(/^ai_resources: no model has credit left \((.*)\)$/s, "$1").split("; ")
    : error.replace(/^every model of the task failed: /, "").split(" · ");
  return list
    .filter((part) => credit || /cut off/.test(part))
    .map((part) => part.split(": ")[0]!.trim())
    .filter((m) => m && !m.includes(" "));
}

/** A model's or the factory's error in plain words, naming the models; the technical message stays one click away. */
function JobError({ error }: { error: string }) {
  const { t } = useI18n();
  const kind = jobErrorKind(error);
  const models = kind === "credit" || kind === "cutOff" ? modelsIn(error, kind === "credit") : [];
  return (
    <Panel tone="warn">
      {kind ? t(`kits.jobs.errors.${kind}`, { models: models.join(", ") || t("kits.jobs.errors.theModel") }) : error}
      {kind && (
        <details className="mt-1 text-xs text-slate-500">
          <summary className="cursor-pointer">{t("kits.jobs.errorDetails")}</summary>
          {error}
        </details>
      )}
    </Panel>
  );
}

/** Where the job is now, in one sentence. */
function JobStatus({ job }: { job: KitJobView }) {
  const { t, formatAt } = useI18n();
  const stage = t(
    `kits.stages.${(job.status === "waiting" && job.output?.stage) || job.stage || "finish"}` as MessageKey,
  );
  const line = job.stuck
    ? t("kits.jobs.line.stuck", { time: clock(formatAt, job.updatedAt) })
    : waitsForCredit(job) && job.retryAt
      ? t("kits.jobs.line.credit", { time: clock(formatAt, job.retryAt) })
      : job.retryAt
        ? t("kits.jobs.line.retry", { attempt: job.attempts, max: job.maxAttempts, time: clock(formatAt, job.retryAt) })
        : job.status === "running"
          ? t("kits.jobs.line.working", { stage, time: clock(formatAt, job.updatedAt) })
          : job.status === "queued"
            ? t("kits.jobs.line.queued", { stage })
            : job.status === "waiting" && job.waitReason === "cost"
              ? t("kits.jobs.line.cost", { spent: euro(job.costEur), cap: euro(job.costCap) })
              : job.status === "waiting"
                ? t("kits.jobs.line.approve", { stage })
                : job.status === "failed"
                  ? t("kits.jobs.line.failed", { stage })
                  : job.status === "cancelled"
                    ? t("kits.jobs.line.cancelled", { stage })
                    : t("kits.jobs.line.done", { time: clock(formatAt, job.finishedAt ?? job.updatedAt) });
  return (
    <p
      className={`text-sm ${job.stuck || job.retryAt || job.status === "failed" ? "text-red-700 dark:text-red-400" : "text-slate-600 dark:text-slate-400"}`}
    >
      {line}
    </p>
  );
}

export function JobCard({
  token,
  job,
  canWrite,
  titles,
  onChanged,
}: {
  token: string;
  job: KitJobView;
  canWrite: boolean;
  titles?: Record<string, string>;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const retryable = job.status === "failed" || job.status === "cancelled" || job.stuck || job.retryAt !== null;
  // A check out of revisions waits for a person: take it as it is, send it back, or plan it anew (ADR 0221, 0224).
  const decision =
    (job.output?.data as { decision?: { check?: string; revisions: number; structural: string[] } } | undefined)
      ?.decision ?? null;
  const decided = decision?.check ? job.checks.find((c) => c.key === decision.check) : undefined;
  const [open, setOpen] = useState(job.status === "waiting" || (retryable && job.status !== "cancelled"));
  const [feedback, setFeedback] = useState("");
  const [cap, setCap] = useState(String(Math.max(job.costCap * 2, job.costEur + 1).toFixed(1)));
  const reached = kitPlanSteps.filter((s) => stepAt(PLAN_STEPS, s) <= stepAt(PLAN_STEPS, job.stage));
  const [from, setFrom] = useState<string>(reached.at(-1) ?? "understand");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(f: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await f();
      setFeedback("");
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const title =
    job.kind === "plan" || job.kind === "verify" || job.kind === "scout" || job.kind === "order"
      ? t(`kits.jobs.kind.${job.kind}`)
      : `${t(`kits.jobs.kind.${job.kind}`)}: ${job.kind === "path" ? job.projectKey : job.blockKey}`;
  const s: JobCardState = {
    token,
    job,
    canWrite,
    titles,
    title,
    open,
    setOpen,
    retryable,
    decision,
    decided,
    reached,
    from,
    setFrom,
    feedback,
    setFeedback,
    cap,
    setCap,
    busy,
    act,
  };
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <JobHead s={s} />
      <div className="mt-2 space-y-2">
        <StepBar job={job} />
        <JobStatus job={job} />
      </div>
      {open && (
        <div className="mt-3 space-y-4">
          {job.error && <JobError error={job.error} />}
          <JobRestart s={s} />
          <JobStepToApprove s={s} />
          <JobCostCap s={s} />
          <JobFacts s={s} />
          <JobModels s={s} />
          <JobLog s={s} />
          <ErrorText error={error} />
        </div>
      )}
    </div>
  );
}
