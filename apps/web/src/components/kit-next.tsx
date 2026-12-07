"use client";

// The way from a design to a course, for one topic (ADR 0226): which steps are done, which one is
// next and what to do there, with the next step's action at hand. The last makes a draft course from
// the approved blocks in the owner's catalogue (ADR 0246).
import { useEffect, useState } from "react";
import type { KitBlockEstimate, KitJobView, KitTopicView } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n, type I18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { estimateLine } from "./kit-estimate";

const active = (j: KitJobView) => j.status === "queued" || j.status === "running";
const euro = (n: number) => `${n.toFixed(2)} €`;
/** What one block's job may spend when many start at once. */
const JOB_CAP = 2;

/** The ids of the kit page's sections a next step can lead to. */
export const KIT_SECTIONS = {
  jobs: "kit-section-jobs",
  plan: "kit-section-plan",
  env: "kit-section-env",
  blocks: "kit-section-blocks",
  projects: "kit-section-projects",
  sources: "kit-section-sources",
} as const;
/** Fired with a section's id when a next step leads there: a page showing one part at a time opens it. */
export const KIT_GO = "academy:kit-go";
const scrollTo = (id: string) => {
  window.dispatchEvent(new CustomEvent(KIT_GO, { detail: id }));
  // The part may only now be shown: scroll once it is drawn.
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
};

type State = "done" | "now" | "wait" | "todo" | "later";
interface Step {
  key: "design" | "environment" | "write" | "check" | "approve" | "project" | "projectApproved" | "compose";
  state: State;
  detail: string;
  action?: { label: string; run: () => void | Promise<void> };
}

const MARK: Record<State, string> = { done: "✓", now: "→", wait: "…", todo: "", later: "" };
const MARK_CLASS: Record<State, string> = {
  done: "border-green-300 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/40 dark:text-green-300",
  now: "border-brand-400 bg-brand-50 text-brand-700 dark:border-brand-600 dark:bg-brand-950/40 dark:text-brand-200",
  wait: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200",
  todo: "border-slate-300 text-slate-400 dark:border-slate-700",
  later: "border-dashed border-slate-300 text-slate-400 dark:border-slate-700",
};

/** Where a topic stands: its blocks by state, the jobs at work on it, and its project. */
function factsOf(topic: KitTopicView, jobs: KitJobView[]) {
  const plan = jobs.find((j) => j.kind === "plan" && (active(j) || j.status === "waiting"));
  const blocks = topic.blockList;
  const working = new Set(
    jobs.filter((j) => j.blockKey && (active(j) || j.status === "waiting")).map((j) => j.blockKey!),
  );
  const unwritten = blocks.filter((b) => b.versions.length === 0);
  const toWrite = unwritten.filter((b) => !working.has(b.key));
  const drafts = blocks.filter((b) => b.versions[0]?.status === "draft");
  const toCheck = drafts.filter(
    (b) => b.versions[0]!.gaps.some((g) => g !== "based_on_not_approved") && !working.has(b.key),
  );
  const ready = drafts.filter((b) => b.versions[0]!.gaps.length === 0);
  const approved = topic.approvedBlocks;
  const path = jobs.find((j) => j.kind === "path" && (active(j) || j.status === "waiting"));
  const project = topic.projects.find((p) => p.status === "approved") ?? topic.projects[0];
  return { plan, blocks, unwritten, toWrite, drafts, toCheck, ready, approved, path, project };
}

/** Where a topic stands (see factsOf). */
type Facts = ReturnType<typeof factsOf>;

/** What the steps' actions do: tell the cost, start many jobs, compose a draft course, make the environment. */
interface Acts {
  estimateText: (count: number) => string | null;
  startMany: (kind: "write" | "check", count: number) => Promise<void>;
  compose: () => Promise<void>;
  environment: () => Promise<void>;
}

/** A next step that leads to a section of the page. */
const go = (id: string, label: string) => ({ label, run: () => scrollTo(id) });

/** The design: done, being made (or waiting), or still to start. */
function designStep(t: I18n["t"], topic: KitTopicView, { plan, blocks }: Facts): Step {
  return topic.plan && !plan
    ? {
        key: "design",
        state: "done",
        detail: t("kits.next.designDone", { modules: topic.modules.length, blocks: blocks.length }),
      }
    : plan
      ? {
          key: "design",
          state: plan.status === "waiting" ? "wait" : "now",
          detail: t(plan.status === "waiting" ? "kits.next.designWaits" : "kits.next.designRuns"),
          action: go(KIT_SECTIONS.jobs, t("kits.next.toJob")),
        }
      : {
          key: "design",
          state: "todo",
          detail: t("kits.next.designTodo"),
          action: go(KIT_SECTIONS.plan, t("kits.plan.start")),
        };
}

/** The lab environment the design asks for: there, or to make from the design. Only for a platform topic. */
function environmentStep(t: I18n["t"], topic: KitTopicView, { environment }: Acts): Step | null {
  // The lab's environments are the platform's: an organisation's topic uses the code lab as it is (ADR 0245).
  if (!(topic.plan?.didactics.environment && topic.workPath === "public")) return null;
  return topic.labEnvironment
    ? { key: "environment", state: "done", detail: topic.labEnvironment.title }
    : {
        key: "environment",
        state: "todo",
        detail: t("kits.next.environmentTodo", {
          env: [topic.plan.didactics.environment.base, ...topic.plan.didactics.environment.blocks].join(" + "),
        }),
        action: { label: t("kits.env.fromDesign"), run: environment },
      };
}

/** Writing the blocks: none planned, all written, or how many are open (with what writing them costs). */
function writeStep(t: I18n["t"], { blocks, unwritten, toWrite }: Facts, { estimateText, startMany }: Acts): Step {
  return blocks.length === 0
    ? { key: "write", state: "todo", detail: t("kits.next.writeNone") }
    : unwritten.length === 0
      ? { key: "write", state: "done", detail: t("kits.next.writeDone", { count: blocks.length }) }
      : {
          key: "write",
          state: toWrite.length ? "todo" : "wait",
          detail: [
            t("kits.next.writeOpen", {
              done: blocks.length - unwritten.length,
              all: blocks.length,
              working: unwritten.length - toWrite.length,
            }),
            toWrite.length ? estimateText(toWrite.length) : null,
          ]
            .filter(Boolean)
            .join(" "),
          action: toWrite.length
            ? {
                label: t("kits.next.writeAll", { count: toWrite.length }),
                run: () => startMany("write", toWrite.length),
              }
            : undefined,
        };
}

/** Checking the drafts: all approved, or how many have gaps and how many are ready. */
function checkStep(t: I18n["t"], { blocks, approved, toCheck, drafts, ready }: Facts, { startMany }: Acts): Step {
  return blocks.length > 0 && approved === blocks.length
    ? { key: "check", state: "done", detail: t("kits.next.checkDone") }
    : {
        key: "check",
        state: toCheck.length ? "todo" : drafts.length ? "wait" : "todo",
        detail: drafts.length
          ? t("kits.next.checkOpen", { gaps: toCheck.length, ready: ready.length })
          : t("kits.next.checkLater"),
        action: toCheck.length
          ? {
              label: t("kits.next.checkAll", { count: toCheck.length }),
              run: () => startMany("check", toCheck.length),
            }
          : undefined,
      };
}

/** Approving the blocks: all approved, or how many are and how many are ready. */
function approveStep(t: I18n["t"], { blocks, approved, drafts, ready }: Facts): Step {
  return blocks.length > 0 && approved === blocks.length
    ? { key: "approve", state: "done", detail: t("kits.next.approveDone", { count: approved }) }
    : {
        key: "approve",
        state: "todo",
        detail:
          drafts.length || approved
            ? t("kits.next.approveOpen", { approved, all: blocks.length, ready: ready.length })
            : t("kits.next.approveLater"),
        action: ready.length ? go(KIT_SECTIONS.blocks, t("kits.next.toBlocks")) : undefined,
      };
}

/** The project: there, being made (or waiting), or still to start. */
function projectStep(t: I18n["t"], topic: KitTopicView, { path }: Facts): Step {
  return topic.projects.length
    ? { key: "project", state: "done", detail: topic.projects.map((p) => p.title).join(", ") }
    : path
      ? {
          key: "project",
          state: path.status === "waiting" ? "wait" : "now",
          detail: t("kits.next.projectRuns"),
          action: go(KIT_SECTIONS.jobs, t("kits.next.toJob")),
        }
      : {
          key: "project",
          state: "todo",
          detail: t("kits.next.projectTodo"),
          action: go(KIT_SECTIONS.projects, t("kits.path.new")),
        };
}

/** The project approved, or still to approve. */
function projectApprovedStep(t: I18n["t"], { project }: Facts): Step {
  return project?.status === "approved"
    ? { key: "projectApproved", state: "done", detail: project.title }
    : {
        key: "projectApproved",
        state: "todo",
        detail: t("kits.next.projectApprove"),
        action: project ? go(KIT_SECTIONS.projects, t("kits.next.toProjects")) : undefined,
      };
}

/** A draft course from what is approved so far; again later makes another draft (ADR 0246). */
function composeStep(t: I18n["t"], topic: KitTopicView, { approved }: Facts, { compose }: Acts): Step {
  return approved > 0
    ? {
        key: "compose",
        state: "todo",
        detail: t(topic.workPath === "public" ? "kits.next.composePlatform" : "kits.next.composeOrg", {
          count: approved,
        }),
        action: { label: t("kits.next.composeAction"), run: compose },
      }
    : { key: "compose", state: "todo", detail: t("kits.next.composeWaits") };
}

/** All steps in order (the environment only where the design asks for one). */
function stepsOf(t: I18n["t"], topic: KitTopicView, facts: Facts, acts: Acts): Step[] {
  const environment = environmentStep(t, topic, acts);
  return [
    designStep(t, topic, facts),
    ...(environment ? [environment] : []),
    writeStep(t, facts, acts),
    checkStep(t, facts, acts),
    approveStep(t, facts),
    projectStep(t, topic, facts),
    projectApprovedStep(t, facts),
    composeStep(t, topic, facts, acts),
  ];
}

/** The next steps of one topic (see the top of this file), with the next one's action at hand. */
export function NextSteps({
  token,
  topic,
  jobs,
  canWrite,
  onChanged,
}: {
  token: string;
  topic: KitTopicView;
  jobs: KitJobView[];
  canWrite: boolean;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // What a block costs about with the current models and effort (ADR 0418), for the write step.
  const [estimate, setEstimate] = useState<KitBlockEstimate | null>(null);
  useEffect(() => {
    let live = true;
    api.topicKits.estimate(token).then(
      (r) => live && setEstimate(r.estimate),
      () => live && setEstimate(null),
    );
    return () => {
      live = false;
    };
  }, [token]);
  // With what would hold a run up, told before it starts (ADR 0505 part 4).
  const estimateText = (count: number) => estimateLine(t, estimate, count);

  const facts = factsOf(topic, jobs);
  const { approved } = facts;

  async function startMany(kind: "write" | "check", count: number) {
    const about = kind === "write" ? estimateText(count) : estimateLine(t, estimate && { ...estimate, eur: 0 }, count);
    if (
      !(await askConfirm(
        `${t(`kits.next.${kind}Confirm`, { count, cap: euro(JOB_CAP), total: euro(JOB_CAP * count) })}${about ? ` ${about}` : ""}`,
      ))
    )
      return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const r = await api.topicKits.startJobs(token, topic.id, { kind, costCap: JOB_CAP });
      setNote(t("kits.next.started", { count: r.started.length }));
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function compose() {
    if (!(await askConfirm(t("kits.next.composeConfirm", { count: approved })))) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const r = await api.topicKits.course(token, topic.id);
      setNote(t("kits.next.composed", { lessons: r.lessons, skipped: r.skipped.length }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function environment() {
    setBusy(true);
    setError(null);
    try {
      await api.topicKits.environmentFromDesign(token, topic.id);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const steps = stepsOf(t, topic, facts, { estimateText, startMany, compose, environment });

  // The next step: the first that isn't done; one that waits on the factory shows what it waits for.
  const next = steps.find((s) => s.state !== "done" && s.state !== "later");
  if (next && next.state === "todo") next.state = "now";

  return (
    <div className="space-y-4" data-testid="kit-next-steps">
      {next ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-brand-200 bg-brand-50/60 p-3 dark:border-brand-900 dark:bg-brand-950/30">
          <div className="min-w-[12rem] flex-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t("kits.next.nowLabel", { step: t(`kits.next.step.${next.key}`) })}
            </div>
            <div className="text-sm text-slate-700 dark:text-slate-300">{next.detail}</div>
          </div>
          {canWrite && next.action && (
            <Button type="button" disabled={busy} onClick={() => void next.action!.run()} data-testid="kit-next-action">
              {next.action.label}
            </Button>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t("kits.next.allDone")}</p>
      )}
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li
            key={s.key}
            className="flex flex-wrap items-start gap-x-3 gap-y-1"
            aria-current={s === next ? "step" : undefined}
          >
            <span
              className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums ${MARK_CLASS[s.state]}`}
            >
              {MARK[s.state] || i + 1}
            </span>
            <div className="min-w-[12rem] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-sm font-semibold ${s.state === "done" || s.state === "later" ? "text-slate-500" : "text-slate-900 dark:text-slate-100"}`}
                >
                  {t(`kits.next.step.${s.key}`)}
                </span>
                {s.state === "wait" && <Badge tone="amber">{t("kits.next.waiting")}</Badge>}
                {s.state === "later" && <Badge>{t("kits.next.notYet")}</Badge>}
              </div>
              <div className="text-sm text-slate-600 dark:text-slate-400">{s.detail}</div>
            </div>
            {canWrite && s.action && s !== next && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void s.action!.run()}>
                {s.action.label}
              </Button>
            )}
          </li>
        ))}
      </ol>
      {note && <p className="text-sm text-green-700 dark:text-green-400">{note}</p>}
      <ErrorText error={error} />
    </div>
  );
}
