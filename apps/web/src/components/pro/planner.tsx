"use client";

/** The Pro planner: study times by weekday. */

import { FormDialog } from "@/components/form-dialog";
import { useEffect, useState } from "react";
import type { ProPlanner } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api, apiDownload } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useRun } from "./run";

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Goals and a weekly study plan, with a calendar file that reminds before each block. */
export function PlannerPanel({ token }: { token: string }) {
  const { t, date } = useI18n();
  const { run, busy, error } = useRun();
  const [plan, setPlan] = useState<ProPlanner | null>(null);
  const [goal, setGoal] = useState({ title: "", due: "" }),
    [block, setBlock] = useState({ weekday: "1", start: "18:00", minutes: "45", title: "" });
  const [adding, setAdding] = useState<"goal" | "block" | null>(null);
  useEffect(() => {
    void run(async () => setPlan(await api.pro.planner(token)));
  }, [token, run]);
  if (!plan) return <ErrorText error={error} />;
  const minutes = plan.blocks.reduce((n, b) => n + b.minutes, 0);
  return (
    <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
      <Card className="space-y-3">
        <h2 className="font-semibold">{t("pro.planner.goals")}</h2>
        <ul className="space-y-2">
          {plan.goals.map((g) => (
            <li key={g.id} className="flex items-start justify-between gap-2 text-sm">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={!!g.doneAt}
                  disabled={busy}
                  onChange={(e) =>
                    void run(async () => setPlan(await api.pro.updateGoal(token, g.id, { done: e.target.checked })))
                  }
                />
                <span className={g.doneAt ? "text-slate-400 line-through" : ""}>
                  {g.title}
                  {g.due && (
                    <span className="block text-xs text-slate-500">{t("pro.planner.due", { date: date(g.due) })}</span>
                  )}
                </span>
              </label>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void run(async () => setPlan(await api.pro.deleteGoal(token, g.id)))}
              >
                {t("pro.remove")}
              </Button>
            </li>
          ))}
        </ul>
        {!plan.goals.length && <p className="text-sm text-slate-500">{t("pro.planner.noGoals")}</p>}
        <div>
          <Button variant="secondary" onClick={() => setAdding("goal")}>
            {t("pro.planner.addGoal")}
          </Button>
        </div>
        {/* Adding a goal or a study time happens in a window. */}
        <FormDialog open={adding === "goal"} onClose={() => setAdding(null)} title={t("pro.planner.addGoal")}>
          <ErrorText error={error} />
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                setPlan(await api.pro.addGoal(token, { title: goal.title, due: goal.due || null }));
                setGoal({ title: "", due: "" });
                setAdding(null);
              });
            }}
          >
            <Field label={t("pro.planner.goal")}>
              <Input
                required
                maxLength={200}
                value={goal.title}
                onChange={(e) => setGoal({ ...goal, title: e.target.value })}
              />
            </Field>
            <Field label={t("pro.planner.dueLabel")}>
              <Input type="date" value={goal.due} onChange={(e) => setGoal({ ...goal, due: e.target.value })} />
            </Field>
            <Button disabled={busy || !goal.title.trim()}>{t("pro.add")}</Button>
          </form>
        </FormDialog>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-semibold">{t("pro.planner.week")}</h2>
        <p className="text-sm text-slate-500">
          {t("pro.planner.weekTotal", { hours: Math.round((minutes / 60) * 10) / 10 })}
        </p>
        <ul className="space-y-1 text-sm">
          {plan.blocks.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2">
              <span>
                <span className="font-medium">
                  {t(`pro.weekdays.${b.weekday as 1 | 2 | 3 | 4 | 5 | 6 | 7}`)} {hhmm(b.startMinute)}
                </span>{" "}
                · {b.minutes} min · {b.title}
              </span>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void run(async () => setPlan(await api.pro.deleteBlock(token, b.id)))}
              >
                {t("pro.remove")}
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button variant="secondary" onClick={() => setAdding("block")}>
            {t("pro.planner.addBlock")}
          </Button>
        </div>
        <FormDialog open={adding === "block"} onClose={() => setAdding(null)} title={t("pro.planner.addBlock")}>
          <ErrorText error={error} />
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const [h, m] = block.start.split(":").map(Number);
              void run(async () => {
                setPlan(
                  await api.pro.addBlock(token, {
                    weekday: Number(block.weekday),
                    startMinute: (h ?? 0) * 60 + (m ?? 0),
                    minutes: Number(block.minutes) || 30,
                    title: block.title,
                  }),
                );
                setBlock({ ...block, title: "" });
                setAdding(null);
              });
            }}
          >
            <Field label={t("pro.planner.day")}>
              <Select value={block.weekday} onChange={(e) => setBlock({ ...block, weekday: e.target.value })}>
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {t(`pro.weekdays.${d}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("pro.planner.start")}>
              <Input type="time" value={block.start} onChange={(e) => setBlock({ ...block, start: e.target.value })} />
            </Field>
            <Field label={t("pro.planner.minutes")}>
              <Input
                type="number"
                min={5}
                max={600}
                value={block.minutes}
                onChange={(e) => setBlock({ ...block, minutes: e.target.value })}
              />
            </Field>
            <Field label={t("pro.planner.what")}>
              <Input
                required
                maxLength={200}
                value={block.title}
                onChange={(e) => setBlock({ ...block, title: e.target.value })}
              />
            </Field>
            <Button disabled={busy || !block.title.trim()}>{t("pro.add")}</Button>
          </form>
        </FormDialog>
        {plan.blocks.length > 0 && (
          <Button
            variant="secondary"
            onClick={() => void run(() => apiDownload(token, "/v1/pro/planner.ics", "study-plan.ics"))}
          >
            {t("pro.planner.calendar")}
          </Button>
        )}
        <p className="text-xs text-slate-500">{t("pro.planner.calendarHint")}</p>
      </Card>
      <div className="lg:col-span-2">
        <ErrorText error={error} />
      </div>
    </div>
  );
}
