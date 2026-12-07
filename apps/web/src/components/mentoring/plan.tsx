"use client";

import { useCallback, useEffect, useState } from "react";
import {
  topics,
  type MentoringEvent,
  type MentoringMilestone,
  type MentoringPlan,
  type MentoringTask,
  type MentoringWorkspace,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Avatar } from "@/components/avatar";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { WorkspaceIcon } from "./icons";
import { MilestoneDialog } from "./milestone-dialog";

/** The plan of a workspace, kept current while either of the two changes it. */
export function usePlan(workspaceId: string) {
  const { session } = useAuth();
  const errorText = useErrorText();
  const [plan, setPlan] = useState<MentoringPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;
  const load = useCallback(() => {
    if (token)
      api
        .mentoringPlan(token, workspaceId)
        .get()
        .then(setPlan)
        .catch((e) => setError(errorText(e)));
  }, [token, workspaceId, errorText]);
  useEffect(load, [load]);
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const e = d as MentoringEvent;
    if (e.kind === "mentoring.plan" && e.workspaceId === workspaceId) load();
  });
  /** Runs a change; the API answers with the new plan. */
  const run = async (fn: (a: ReturnType<typeof api.mentoringPlan>) => Promise<MentoringPlan>) => {
    if (!token) return false;
    setError(null);
    try {
      setPlan(await fn(api.mentoringPlan(token, workspaceId)));
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  return { plan, error, run };
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="block h-2 overflow-hidden rounded-full bg-[#eef3fa]"
    >
      <span className="block h-full rounded-full bg-teal-500 transition-[width]" style={{ width: `${value}%` }} />
    </span>
  );
}

/** The overall progress as a ring. */
export function ProgressRing({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className="grid size-24 shrink-0 place-items-center rounded-full"
      style={{ background: `conic-gradient(#1fb5b0 ${value}%, #eef3fa 0)` }}
    >
      <span className="grid size-[4.5rem] place-items-center rounded-full bg-white text-lg font-bold tabular-nums">
        {value} %
      </span>
    </div>
  );
}

function DueTag({ task }: { task: Pick<MentoringTask, "dueOn" | "done" | "overdue"> }) {
  const { t, day } = useI18n();
  if (!task.dueOn) return null;
  const late = task.overdue;
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${late ? "bg-amber-100 text-amber-900" : "bg-[#eef3fa] text-[#3d4f6b]"}`}
    >
      {late
        ? t("mentoring.tasks.overdue", { date: day(task.dueOn) })
        : t("mentoring.tasks.due", { date: day(task.dueOn) })}
    </span>
  );
}

type Filter = "open" | "mine" | "other" | "done";

/** Tasks: for either of the two, from either of the two; ticked off by either. */
export function WorkspaceTasks({ workspace: w }: { workspace: MentoringWorkspace }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const { plan, error, run } = usePlan(w.id);
  const [filter, setFilter] = useState<Filter>("open");
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState(w.mentee.id);
  const [milestone, setMilestone] = useState("");
  const [due, setDue] = useState("");
  if (!session) return null;
  const me = session.user.id;
  const other = w.role === "mentor" ? w.mentee : w.mentor;
  const people = new Map([w.mentor, w.mentee].map((p) => [p.id, p]));
  const active = w.status === "active";
  if (!plan)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-[#5b6b84]">{t("common.loading")}</p>;
  const milestones = new Map(plan.milestones.map((m) => [m.id, m]));
  const shown = plan.tasks.filter((x) =>
    filter === "done"
      ? x.done
      : !x.done && (filter === "open" || (filter === "mine" ? x.assigneeId === me : x.assigneeId === other.id)),
  );
  const filters: [Filter, string][] = [
    ["open", t("mentoring.tasks.filterOpen")],
    ["mine", t("mentoring.tasks.filterMine")],
    ["other", t("mentoring.tasks.filterOther", { name: other.name })],
    ["done", t("mentoring.tasks.filterDone")],
  ];

  return (
    <div className="space-y-4">
      <div role="group" aria-label={t("mentoring.tasks.filter")} className="flex flex-wrap gap-1.5">
        {filters.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={`min-h-9 rounded-full border px-3 text-sm ${filter === id ? "border-[#1a3865] bg-[#1a3865] text-white" : "border-[#e1e8f3] bg-white text-[#3d4f6b] hover:border-teal-500"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <ErrorText error={error} />
      <section className="rounded-xl border border-[#e1e8f3] bg-white">
        {shown.length === 0 ? (
          <p className="p-4 text-sm text-[#5b6b84]">
            {filter === "done" ? t("mentoring.tasks.noneDone") : t("mentoring.tasks.none")}
          </p>
        ) : (
          <ul className="divide-y divide-[#e1e8f3]">
            {shown.map((x) => {
              const who = people.get(x.assigneeId);
              const ms = x.milestoneId ? milestones.get(x.milestoneId) : undefined;
              return (
                <li key={x.id} className="flex items-center gap-3 px-3 py-2.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={x.done}
                    aria-label={t("mentoring.tasks.toggle", { title: x.title })}
                    disabled={!active}
                    onClick={() => run((a) => a.updateTask(x.id, { done: !x.done }))}
                    className={`grid size-6 shrink-0 place-items-center rounded-md border-2 ${x.done ? "border-teal-500 bg-teal-500 text-[#06211f]" : "border-[#cfd9e8] bg-white hover:border-teal-500"}`}
                  >
                    {x.done && <WorkspaceIcon name="check" className="size-3.5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={`break-words ${x.done ? "text-[#5b6b84] line-through" : "font-medium"}`}>{x.title}</p>
                    {ms && (
                      <p className="text-xs text-[#5b6b84]">{t("mentoring.tasks.inMilestone", { title: ms.title })}</p>
                    )}
                  </div>
                  <DueTag task={x} />
                  {who && <Avatar name={who.name} url={who.avatarUrl} size="sm" />}
                  {active && (x.createdBy === me || w.role === "mentor") && (
                    <button
                      type="button"
                      aria-label={t("mentoring.tasks.remove", { title: x.title })}
                      title={t("common.remove")}
                      onClick={() => run((a) => a.deleteTask(x.id))}
                      className="grid size-8 shrink-0 place-items-center rounded-lg text-[#5b6b84] hover:bg-[#eef3fa] hover:text-red-700"
                    >
                      <WorkspaceIcon name="trash" className="size-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {active && (
          <form
            className="flex flex-wrap items-end gap-2 border-t border-[#e1e8f3] p-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run((a) =>
                a.addTask({
                  title: title.trim(),
                  assigneeId: assignee,
                  milestoneId: milestone || null,
                  dueOn: due || null,
                }),
              );
              if (ok) {
                setTitle("");
                setDue("");
                setFilter("open");
              }
            }}
          >
            <div className="min-w-48 flex-1">
              <Field label={t("mentoring.tasks.new")}>
                <Input
                  value={title}
                  maxLength={200}
                  required
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("mentoring.tasks.newPlaceholder")}
                />
              </Field>
            </div>
            <Field label={t("mentoring.tasks.for")}>
              <select
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                className="min-h-10 rounded-lg border border-[#e1e8f3] bg-white px-2 text-sm"
              >
                <option value={w.mentee.id}>{w.mentee.id === me ? t("mentoring.tasks.me") : w.mentee.name}</option>
                <option value={w.mentor.id}>{w.mentor.id === me ? t("mentoring.tasks.me") : w.mentor.name}</option>
              </select>
            </Field>
            {plan.milestones.length > 0 && (
              <Field label={t("mentoring.tasks.milestone")}>
                <select
                  value={milestone}
                  onChange={(e) => setMilestone(e.target.value)}
                  className="min-h-10 max-w-56 rounded-lg border border-[#e1e8f3] bg-white px-2 text-sm"
                >
                  <option value="">{t("mentoring.tasks.noMilestone")}</option>
                  {plan.milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={t("mentoring.tasks.dueLabel")}>
              <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="w-40" />
            </Field>
            <Button type="submit" disabled={!title.trim()}>
              {t("mentoring.tasks.add")}
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}

/** Milestones as a timeline: progress from their tasks; the mentor sets, orders and closes them. */
export function WorkspaceMilestones({ workspace: w }: { workspace: MentoringWorkspace }) {
  const { t, day } = useI18n();
  const { plan, error, run } = usePlan(w.id);
  /** The milestone in the window: one to edit, a new one, or none. */
  const [editing, setEditing] = useState<MentoringMilestone | "new" | null>(null);
  const mentor = w.role === "mentor" && w.status === "active";
  if (!plan)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-[#5b6b84]">{t("common.loading")}</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 text-sm text-[#5b6b84]">
          {mentor ? t("mentoring.milestones.introMentor") : t("mentoring.milestones.intro")}
        </p>
        {mentor && <Button onClick={() => setEditing("new")}>{t("mentoring.milestones.new")}</Button>}
      </div>
      {!editing && <ErrorText error={error} />}
      {editing && (
        <MilestoneDialog
          initial={editing === "new" ? undefined : editing}
          error={error}
          onClose={() => setEditing(null)}
          onSave={(v) => run((a) => (editing === "new" ? a.addMilestone(v) : a.updateMilestone(editing.id, v)))}
        />
      )}
      {plan.milestones.length === 0 ? (
        <p className="rounded-xl border border-[#e1e8f3] bg-white p-4 text-sm text-[#5b6b84]">
          {mentor ? t("mentoring.milestones.emptyMentor") : t("mentoring.milestones.empty")}
        </p>
      ) : (
        <ol className="space-y-0">
          {plan.milestones.map((m, i) => {
            const tasks = plan.tasks.filter((x) => x.milestoneId === m.id);
            const done = tasks.filter((x) => x.done).length;
            const last = i === plan.milestones.length - 1;
            return (
              <li key={m.id} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
                <div className="flex flex-col items-center" aria-hidden>
                  <span
                    className={`mt-5 size-4 rounded-full border-[3px] ${m.progress === 100 ? "border-teal-500 bg-teal-500" : m.progress > 0 ? "border-teal-500 bg-white" : "border-[#cfd9e8] bg-white"}`}
                  />
                  {!last && <span className="w-0.5 flex-1 bg-[#e1e8f3]" />}
                </div>
                <section className="my-2 rounded-xl border border-[#e1e8f3] bg-white p-4">
                  <div className="flex flex-wrap items-start gap-2">
                    <h3 className="min-w-0 flex-1 font-semibold break-words">{m.title}</h3>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${m.progress === 100 ? "bg-teal-50 text-teal-800" : "bg-[#eef3fa] text-[#3d4f6b]"}`}
                    >
                      {m.progress === 100
                        ? t("mentoring.milestones.reached")
                        : m.dueOn
                          ? t("mentoring.tasks.due", { date: day(m.dueOn) })
                          : t("mentoring.milestones.open")}
                    </span>
                  </div>
                  {m.description && <p className="mt-1 text-sm whitespace-pre-line text-[#5b6b84]">{m.description}</p>}
                  <div className="mt-3">
                    <ProgressBar value={m.progress} label={t("mentoring.milestones.progressOf", { title: m.title })} />
                  </div>
                  <p className="mt-1.5 text-xs text-[#5b6b84] tabular-nums">
                    {t("mentoring.milestones.summary", { progress: m.progress, done, total: tasks.length })}
                    {m.completedAt ? ` · ${t("mentoring.milestones.byHand")}` : ""}
                  </p>
                  {mentor && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Button
                        variant="secondary"
                        onClick={() => run((a) => a.updateMilestone(m.id, { done: !m.completedAt }))}
                      >
                        {m.completedAt ? t("mentoring.milestones.reopen") : t("mentoring.milestones.markReached")}
                      </Button>
                      <Button variant="ghost" onClick={() => setEditing(m)}>
                        {t("mentoring.workspace.edit")}
                      </Button>
                      <button
                        type="button"
                        disabled={i === 0}
                        aria-label={t("mentoring.milestones.moveUp")}
                        title={t("mentoring.milestones.moveUp")}
                        onClick={() => run((a) => a.updateMilestone(m.id, { move: -1 }))}
                        className="grid size-9 place-items-center rounded-lg text-[#3d4f6b] hover:bg-[#eef3fa] disabled:opacity-40"
                      >
                        <WorkspaceIcon name="up" className="size-4" />
                      </button>
                      <button
                        type="button"
                        disabled={last}
                        aria-label={t("mentoring.milestones.moveDown")}
                        title={t("mentoring.milestones.moveDown")}
                        onClick={() => run((a) => a.updateMilestone(m.id, { move: 1 }))}
                        className="grid size-9 place-items-center rounded-lg text-[#3d4f6b] hover:bg-[#eef3fa] disabled:opacity-40"
                      >
                        <WorkspaceIcon name="down" className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("mentoring.milestones.remove", { title: m.title })}
                        title={t("common.remove")}
                        onClick={() => run((a) => a.deleteMilestone(m.id))}
                        className="grid size-9 place-items-center rounded-lg text-[#5b6b84] hover:bg-[#eef3fa] hover:text-red-700"
                      >
                        <WorkspaceIcon name="trash" className="size-4" />
                      </button>
                    </div>
                  )}
                </section>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** For the overview: overall progress, the viewer's next tasks and the milestones in short. */
export function PlanSummary({
  workspace: w,
  onOpen,
}: {
  workspace: MentoringWorkspace;
  onOpen: (tab: "tasks" | "milestones") => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const { plan } = usePlan(w.id);
  if (!session || !plan) return null;
  const mine = plan.tasks.filter((x) => !x.done && x.assigneeId === session.user.id).slice(0, 4);
  const overall = plan.milestones.length
    ? Math.round(plan.milestones.reduce((s, m) => s + m.progress, 0) / plan.milestones.length)
    : null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="rounded-xl border border-[#e1e8f3] bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold">{t("mentoring.tasks.nextForYou")}</h2>
        {mine.length ? (
          <ul className="space-y-2">
            {mine.map((x) => (
              <li key={x.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 break-words">{x.title}</span>
                <DueTag task={x} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[#5b6b84]">{t("mentoring.tasks.allDone")}</p>
        )}
        <button
          type="button"
          onClick={() => onOpen("tasks")}
          className="mt-3 text-sm font-medium text-teal-700 hover:underline"
        >
          {t("mentoring.tasks.all")}
        </button>
      </section>
      <section className="rounded-xl border border-[#e1e8f3] bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold">{t("mentoring.workspace.tabs.milestones")}</h2>
        {overall === null ? (
          <p className="text-sm text-[#5b6b84]">
            {w.role === "mentor" ? t("mentoring.milestones.emptyMentor") : t("mentoring.milestones.empty")}
          </p>
        ) : (
          <div className="flex items-center gap-4">
            <ProgressRing value={overall} label={t("mentoring.milestones.overall", { progress: overall })} />
            <ul className="min-w-0 flex-1 space-y-2">
              {plan.milestones.slice(0, 4).map((m) => (
                <li key={m.id}>
                  <p className="flex justify-between gap-2 text-xs">
                    <span className="truncate">{m.title}</span>
                    <span className="text-[#5b6b84] tabular-nums">{m.progress} %</span>
                  </p>
                  <ProgressBar value={m.progress} label={t("mentoring.milestones.progressOf", { title: m.title })} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="button"
          onClick={() => onOpen("milestones")}
          className="mt-3 text-sm font-medium text-teal-700 hover:underline"
        >
          {t("mentoring.milestones.all")}
        </button>
      </section>
    </div>
  );
}
