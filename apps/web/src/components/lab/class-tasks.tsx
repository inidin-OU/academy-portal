"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LabTask } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { useDialog } from "@/components/form-dialog";
import { Badge, Button, Card, ErrorText, Field, Input } from "../ui";
import { projectLanguageName } from "./names";
import { TaskDialog } from "./task-dialog";
import { TaskOverview } from "./task-overview";
import { LabAiLimitsFold } from "./ai-limits";
import { ClassWorkplace } from "./class-workplace";

/**
 * The lab hours each participant has for the class's tasks in a lab environment (ADR 0215): set by
 * its trainers, none for no limit. Sessions end when a participant's hours are used. Folded, with
 * the hours in its summary line.
 */
function LabHoursFold({ token, classId }: { token: string; classId: string }) {
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const [hours, setHours] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .labTasks(token)
      .settings(classId)
      .then(
        (r) => {
          setSaved(r.settings.hoursPerLearner);
          setHours(r.settings.hoursPerLearner === null ? "" : String(r.settings.hoursPerLearner));
        },
        (e) => setError(errorText(e)),
      );
  }, [token, classId, errorText]);
  if (hours === null) return error ? <ErrorText error={error} /> : null;
  const value = hours.trim() === "" ? null : Number(hours.replace(",", "."));
  const valid = value === null || (Number.isFinite(value) && value >= 0.5 && value <= 1000);
  const state =
    saved === null
      ? t("lab.tasks.hours.none")
      : t("lab.tasks.hours.set", { hours: number(saved, { maximumFractionDigits: 1 }) });
  async function save() {
    setError(null);
    try {
      setSaved((await api.labTasks(token).setSettings(classId, { hoursPerLearner: value })).settings.hoursPerLearner);
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Fold title={t("lab.tasks.hours.label")} meta={state} testId="lab-hours">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <Field label={t("lab.tasks.hours.label")} hint={state}>
            <Input
              inputMode="decimal"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              placeholder={t("lab.tasks.hours.placeholder")}
            />
          </Field>
        </div>
        <Button type="button" variant="secondary" disabled={!valid || value === saved} onClick={() => void save()}>
          {t("lab.tasks.hours.save")}
        </Button>
      </div>
      <ErrorText error={error} />
    </Fold>
  );
}

function TaskRow({
  task,
  open,
  onToggle,
  onEdit,
  onArchive,
  children,
}: {
  task: LabTask;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onArchive: () => void;
  children: ReactNode;
}) {
  const { t, dateTime } = useI18n();
  return (
    <li className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold break-words">{task.title}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge>{projectLanguageName(task.language, t)}</Badge>
            {task.dueAt && <span>{t("lab.due", { date: dateTime(task.dueAt) })}</span>}
            <span>
              {t("lab.tasks.counts", { submitted: task.submitted, learners: task.learners, decided: task.decided })}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="secondary" className="text-xs" onClick={onToggle}>
            {open ? t("lab.tasks.closeOverview") : t("lab.tasks.overview")}
          </Button>
          <Button type="button" variant="ghost" className="text-xs" onClick={onEdit}>
            {t("lab.tasks.edit")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-xs text-red-600! dark:text-red-400!"
            onClick={onArchive}
          >
            {t("lab.tasks.archive")}
          </Button>
        </div>
      </div>
      {open && children}
    </li>
  );
}

/**
 * The coding tasks of a class, for its trainers: set them, see who handed in, decide. "New coding
 * task" and "Edit" open a window above the list; the list stays where it was.
 */
export function ClassLabTasks({ token, classId }: { token: string; classId: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const tasks = useMemo(() => api.labTasks(token), [token]);
  const [list, setList] = useState<LabTask[] | null>(null);
  const editing = useDialog<{ task: LabTask | null }>();
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      tasks.ofClass(classId).then(
        (r) => setList(r.tasks),
        (e) => setError(errorText(e)),
      ),
    [tasks, classId, errorText],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function archive(task: LabTask) {
    if (!(await askConfirm(t("lab.tasks.archiveConfirm", { title: task.title })))) return;
    try {
      await tasks.archive(task.id);
      setOpen(null);
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Card className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("lab.tasks.title")}</h2>
          <p className="mt-0.5 text-sm text-slate-500">{t("lab.tasks.subtitle")}</p>
        </div>
        <Button type="button" onClick={() => editing.show({ task: null })}>
          {t("lab.tasks.new")}
        </Button>
      </div>
      <ErrorText error={error} />
      {list && list.some((task) => task.environment) && <LabHoursFold token={token} classId={classId} />}
      {list && list.some((task) => task.environment) && <LabAiLimitsFold token={token} classId={classId} />}
      {list && list.some((task) => task.environment) && <ClassWorkplace token={token} classId={classId} />}
      {list && list.length === 0 && <p className="text-sm text-slate-500">{t("lab.tasks.empty")}</p>}
      <ul className="space-y-3">
        {list?.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            open={open === task.id}
            onToggle={() => setOpen(open === task.id ? null : task.id)}
            onEdit={() => editing.show({ task })}
            onArchive={() => void archive(task)}
          >
            <TaskOverview token={token} taskId={task.id} onGraded={load} />
          </TaskRow>
        ))}
      </ul>
      {editing.value && (
        <TaskDialog
          token={token}
          classId={classId}
          task={editing.value.task}
          onClose={editing.hide}
          onSaved={() => void load()}
        />
      )}
    </Card>
  );
}
