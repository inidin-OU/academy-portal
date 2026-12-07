"use client";

/** The parts of a factory job's card: its head, restarting, the step to approve, the cost cap, and its details. */
import { askConfirm } from "@/components/dialogs";
import { joinDictation, WithDictation } from "@/components/dictation";
import { Badge, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { type MessageKey, useI18n } from "@/lib/i18n";
import type { KitJobView, kitPlanSteps } from "@academy/contracts";
import type { Dispatch, SetStateAction } from "react";
import { checkLabel, CheckList, JobBrief, LegacyCritique, legacyRounds } from "../kit-checks";
import { Fold } from "../kit-views";
import { euro, JOB_TONE } from "./common";
import { waitsForCredit } from "./job-credit";
import { StepOutput } from "./step-output";

/** What a job's card holds and does, for its parts. */
export interface JobCardState {
  token: string;
  job: KitJobView;
  canWrite: boolean;
  titles?: Record<string, string> | undefined;
  title: string;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  retryable: boolean;
  decision: { check?: string; revisions: number; structural: string[] } | null;
  decided: KitJobView["checks"][number] | undefined;
  reached: (typeof kitPlanSteps)[number][];
  from: string;
  setFrom: (from: string) => void;
  feedback: string;
  setFeedback: Dispatch<SetStateAction<string>>;
  cap: string;
  setCap: (cap: string) => void;
  busy: boolean;
  act: (f: () => Promise<unknown>) => Promise<void>;
}

/** The card's head: the job, its status and wait, its costs; a click folds it. */
export function JobHead({ s }: { s: JobCardState }) {
  const { t } = useI18n();
  const { job, title, open, setOpen } = s;
  return (
    <>
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-2 text-left"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="font-medium">{title}</span>
        <Badge tone={job.stuck || job.retryAt ? "amber" : JOB_TONE[job.status]}>
          {t(
            job.stuck
              ? "kits.jobs.status.stuck"
              : waitsForCredit(job)
                ? "kits.jobs.status.credit"
                : job.retryAt
                  ? "kits.jobs.status.retrying"
                  : `kits.jobs.status.${job.status}`,
          )}
        </Badge>
        {job.status === "waiting" && job.waitReason && (
          <Badge tone="amber">{t(`kits.jobs.wait.${job.waitReason}`)}</Badge>
        )}
        <span className="ml-auto text-xs text-slate-500">
          {euro(job.costEur)} / {euro(job.costCap)}
        </span>
      </button>
    </>
  );
}

/** Running a job again, and a design again from a step it reached. */
export function JobRestart({ s }: { s: JobCardState }) {
  const { t } = useI18n();
  const { token, job, canWrite, retryable, decision, reached, from, setFrom, busy, act } = s;
  return (
    <>
      {canWrite && (retryable || decision) && (
        <div className="flex flex-wrap items-end gap-2">
          {retryable && (
            <Button type="button" disabled={busy} onClick={() => act(() => api.topicKits.retryJob(token, job.id))}>
              {t("kits.jobs.retryNow")}
            </Button>
          )}
          {job.kind === "plan" && reached.length > 1 && (
            <>
              <Field label={t("kits.jobs.restartFrom")}>
                <Select value={from} onChange={(e) => setFrom(e.target.value)}>
                  {reached.map((s) => (
                    <option key={s} value={s}>
                      {t(`kits.stages.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={async () => {
                  if (
                    await askConfirm(t("kits.jobs.restartConfirm", { stage: t(`kits.stages.${from}` as MessageKey) }))
                  )
                    await act(() => api.topicKits.retryJob(token, job.id, from));
                }}
              >
                {t("kits.jobs.restartButton")}
              </Button>
            </>
          )}
        </div>
      )}
    </>
  );
}

/** The step done, to approve or send back, with a decision a check out of revisions asks for. */
export function JobStepToApprove({ s }: { s: JobCardState }) {
  const { t } = useI18n();
  const { token, job, canWrite, decision, decided, feedback, setFeedback, busy, act } = s;
  return (
    <>
      {job.output && (
        <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3 dark:border-amber-900 dark:bg-amber-950/20">
          <div className="text-sm font-semibold">
            {t("kits.jobs.stepDone", { stage: t(`kits.stages.${job.output.stage}` as MessageKey) })}
          </div>
          {decision && (
            <div className="space-y-1 text-sm" data-testid="kit-plan-decision">
              <p>
                {t("kits.jobs.decision", {
                  count: decision.revisions,
                  check: decided ? checkLabel(t, decided, job.checks) : t("kits.checks.theDesign"),
                })}
              </p>
              {decision.structural.length > 0 && (
                <p className="text-red-700 dark:text-red-400">
                  {t("kits.jobs.decisionStructural", { problems: decision.structural.slice(0, 3).join("; ") })}
                </p>
              )}
            </div>
          )}
          <StepOutput stage={job.output.stage} data={job.output.data} />
          {canWrite && (
            <div className="space-y-2 border-t border-amber-200 pt-3 dark:border-amber-900">
              <Button
                type="button"
                disabled={busy || (decision?.structural.length ?? 0) > 0}
                onClick={() => act(() => api.topicKits.approveStep(token, job.id))}
              >
                {t(decision ? "kits.jobs.takeAsIs" : "kits.jobs.approve")}
              </Button>
              <Field
                label={t("kits.jobs.returnLabel")}
                hint={t(job.output.returnTo === "repair" ? "kits.jobs.returnRepair" : "kits.jobs.returnAgain")}
              >
                <WithDictation onText={(said) => setFeedback((v) => joinDictation(v, said))}>
                  <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={3} maxLength={4000} />
                </WithDictation>
              </Field>
              <Button
                type="button"
                variant="secondary"
                disabled={busy || !feedback.trim()}
                onClick={() => act(() => api.topicKits.returnStep(token, job.id, feedback.trim()))}
              >
                {t("kits.jobs.returnSend")}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** A job waiting at its cap goes on with a higher one. */
export function JobCostCap({ s }: { s: JobCardState }) {
  const { t } = useI18n();
  const { token, job, canWrite, cap, setCap, busy, act } = s;
  return (
    <>
      {canWrite && job.status === "waiting" && job.waitReason === "cost" && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t("kits.jobs.newCap")}>
            <Input type="number" min={0.1} max={50} step={0.5} value={cap} onChange={(e) => setCap(e.target.value)} />
          </Field>
          <Button
            type="button"
            disabled={busy}
            onClick={() => act(() => api.topicKits.resumeJob(token, job.id, Number(cap)))}
          >
            {t("kits.jobs.resume")}
          </Button>
        </div>
      )}
    </>
  );
}

/** A job's brief, checks and older critique. */
export function JobFacts({ s }: { s: JobCardState }) {
  const { t } = useI18n();
  const { job, titles } = s;
  return (
    <>
      {job.kind === "plan" && (
        <Fold
          title={t("kits.brief.heading")}
          meta={
            job.brief
              ? t("kits.brief.meta", { level: t(`kits.levels.${job.brief.targetLevel}`), hours: job.brief.hours })
              : undefined
          }
          open={!job.output}
          testId="kit-job-brief"
        >
          <JobBrief job={job} />
        </Fold>
      )}
      {job.checks.length > 0 && (
        <Fold
          title={t("kits.checks.title")}
          meta={t("kits.checks.meta", {
            done: job.checks.filter((c) => c.status === "passed" || c.status === "accepted").length,
            all: job.checks.length,
          })}
          open
        >
          <CheckList checks={job.checks} />
        </Fold>
      )}
      {job.kind === "plan" && job.checks.length === 0 && legacyRounds(job.log).rounds.length > 0 && (
        <Fold
          title={t("kits.legacy.heading")}
          meta={t("kits.legacy.meta", { count: legacyRounds(job.log).rounds.length })}
          open
        >
          <LegacyCritique log={job.log} titles={titles} />
        </Fold>
      )}
    </>
  );
}

/** The models a job's calls used, and what they cost. */
export function JobModels({ s }: { s: JobCardState }) {
  const { t } = useI18n();
  const { job } = s;
  return (
    <>
      {Object.keys(job.models).length > 0 && (
        <Fold
          title={t("kits.jobs.models")}
          meta={t("kits.jobs.modelsMeta", {
            cost: euro(job.costEur),
            calls: Object.values(job.models).reduce((n, m) => n + (m?.calls ?? 0), 0),
          })}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="py-1.5 pr-4 font-medium">{t("kits.jobs.task")}</th>
                  <th className="py-1.5 pr-4 font-medium">{t("kits.jobs.model")}</th>
                  <th className="py-1.5 pr-4 text-right font-medium">{t("kits.jobs.calls")}</th>
                  <th className="py-1.5 text-right font-medium">{t("kits.jobs.cost")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {Object.entries(job.models).map(([task, m]) => (
                  <tr key={task}>
                    <td className="py-1.5 pr-4 font-medium">{t(`kits.tasks.${task}` as MessageKey)}</td>
                    <td className="py-1.5 pr-4 text-slate-600 dark:text-slate-400">
                      {m!.provider} {m!.model}
                    </td>
                    <td className="py-1.5 pr-4 text-right tabular-nums">{m!.calls}</td>
                    <td className="py-1.5 text-right tabular-nums">{euro(m!.costEur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
    </>
  );
}

/** A job's log, and cancelling it. */
export function JobLog({ s }: { s: JobCardState }) {
  const { t, formatAt } = useI18n();
  const { token, job, canWrite, busy, act } = s;
  return (
    <>
      <Fold title={t("kits.jobs.log")} meta={t("kits.jobs.logMeta", { count: job.log.length })}>
        <ol className="space-y-1.5 text-sm">
          {job.log.map((l, i) => (
            <li key={i} className="flex gap-3">
              <span className="w-16 shrink-0 text-xs tabular-nums text-slate-400">
                {formatAt(l.at, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
              <span className="w-32 shrink-0 text-xs font-medium text-slate-500">
                {t(`kits.stages.${l.stage}` as MessageKey)}
              </span>
              <span className="min-w-0 flex-1 text-slate-700 dark:text-slate-300">{l.note}</span>
            </li>
          ))}
        </ol>
      </Fold>
      {canWrite && ["queued", "running", "waiting"].includes(job.status) && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (await askConfirm(t("kits.jobs.cancelConfirm"))) await act(() => api.topicKits.cancelJob(token, job.id));
          }}
        >
          {t("kits.jobs.cancel")}
        </Button>
      )}
    </>
  );
}
