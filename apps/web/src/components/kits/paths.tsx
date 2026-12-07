/** Projects' paths (ADR 0196): starting one, and its brief, specification, plan, tests and lessons. */
import { askConfirm } from "@/components/dialogs";
import { Markdown } from "@/components/markdown";
import { Badge, Button, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import type { KitPathBrief, KitPathPlan, KitPathSpec, KitProjectLesson, KitTest } from "@academy/contracts";
import { type FormEvent, useState } from "react";
import { Chips } from "../kit-views";
import { euro, List } from "./common";
import { Panel } from "./design";

export const PATH_STEPS = ["brief", "spec", "milestones", "lessons", "tests", "apply"] as const;
const testAdapter = (x: KitTest) => x.adapter ?? (x.http ? "http" : "io");

export function StartPath({ token, id, onStarted }: { token: string; id: string; onStarted: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    projectKey: "",
    idea: "",
    goal: "",
    learner: "",
    hours: "20",
    notes: "",
    stepwise: true,
    costCap: "0",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set =
    (k: "projectKey" | "idea" | "goal" | "learner" | "hours" | "notes" | "costCap") =>
    (e: { target: { value: string } }) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!open)
    return (
      <Button variant="secondary" type="button" onClick={() => setOpen(true)}>
        {t("kits.path.new")}
      </Button>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    const cap = Number(form.costCap);
    if (!(await askConfirm(t("kits.plan.confirm", { cap: euro(cap) })))) return;
    setBusy(true);
    setError(null);
    try {
      await api.topicKits.path(token, id, {
        projectKey: form.projectKey,
        idea: form.idea,
        goal: form.goal,
        learner: form.learner,
        hours: Number(form.hours),
        notes: form.notes,
        stepwise: form.stepwise,
        costCap: cap,
      });
      setOpen(false);
      onStarted();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-700"
    >
      <p className="text-sm text-slate-500">{t("kits.path.intro")}</p>
      <Field label={t("kits.path.idea")} hint={t("kits.path.ideaHint")}>
        <Textarea value={form.idea} onChange={set("idea")} rows={2} required maxLength={2000} />
      </Field>
      <Field label={t("kits.path.goal")} hint={t("kits.path.goalHint")}>
        <Textarea value={form.goal} onChange={set("goal")} rows={2} required maxLength={1000} />
      </Field>
      <Field label={t("kits.path.learner")} hint={t("kits.path.learnerHint")}>
        <Textarea value={form.learner} onChange={set("learner")} rows={2} required maxLength={2000} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("kits.path.key")} hint={t("kits.fields.keyHint")}>
          <Input value={form.projectKey} onChange={set("projectKey")} required pattern="[a-z0-9][a-z0-9-]{0,59}" />
        </Field>
        <Field label={t("kits.path.hours")}>
          <Input type="number" min={2} max={200} value={form.hours} onChange={set("hours")} required />
        </Field>
        <Field label={t("kits.plan.costCap")}>
          <Input type="number" min={0.5} max={50} step={0.5} value={form.costCap} onChange={set("costCap")} required />
        </Field>
      </div>
      <Field label={t("kits.plan.notes")}>
        <Textarea value={form.notes} onChange={set("notes")} rows={2} maxLength={4000} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={form.stepwise}
          onChange={(e) => setForm((f) => ({ ...f, stepwise: e.target.checked }))}
        />
        <span>
          {t("kits.plan.stepwise")}
          <span className="block text-xs text-slate-500">{t("kits.plan.stepwiseHint")}</span>
        </span>
      </label>
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {t("kits.path.start")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

export function PathBriefView({ b }: { b: KitPathBrief }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Panel
        title={b.title}
        aside={<Badge tone={b.fits ? "green" : "amber"}>{t(b.fits ? "kits.path.fits" : "kits.path.adjusted")}</Badge>}
      >
        {b.summary}
      </Panel>
      <div className="grid gap-3 md:grid-cols-2">
        <Panel title={t("kits.path.runsAtEnd")}>{b.runsAtEnd}</Panel>
        <Panel title={t("kits.path.forThePerson")}>{b.forThePerson}</Panel>
      </div>
      {b.adjustments.length > 0 && (
        <Panel title={t("kits.path.adjustments")} tone="warn">
          <List items={b.adjustments} />
        </Panel>
      )}
      {b.alternatives.length > 0 && (
        <Panel title={t("kits.path.alternatives")}>
          <List items={b.alternatives} />
        </Panel>
      )}
      {b.openQuestions.length > 0 && (
        <Panel title={t("kits.design.openQuestions")} tone="warn">
          <List items={b.openQuestions} />
        </Panel>
      )}
    </div>
  );
}

export function PathSpecView({ s }: { s: KitPathSpec }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Panel title={t("kits.path.spec")}>
        <Markdown>{s.spec}</Markdown>
      </Panel>
      <Panel title={t("kits.path.features")}>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {s.features.map((f) => (
            <li key={f.key} className="py-2 first:pt-0 last:pb-0">
              <span className="font-medium">{f.title}</span>
              <span className="block text-xs text-slate-500">{f.acceptance}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <div className="grid gap-3 md:grid-cols-2">
        <Panel title={t("kits.path.layout")}>{s.layout}</Panel>
        <Panel title={t("kits.path.data")}>{s.data}</Panel>
      </div>
    </div>
  );
}

export function PathPlanView({ p }: { p: KitPathPlan }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Panel title={t("kits.path.basics")}>
        <Chips items={p.basics} />
      </Panel>
      <Panel title={t("kits.path.milestones")}>
        <ol className="divide-y divide-slate-200 dark:divide-slate-800">
          {p.milestones.map((m, i) => (
            <li key={m.key} className="space-y-1 py-2 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{i + 1}</Badge>
                <span className="font-medium">{m.title}</span>
              </div>
              <div>{m.goal}</div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {t("kits.path.bringsIn")}: <Chips items={m.competencies} tone="brand" /> · {t("kits.path.taughtBy")}:{" "}
                <Chips items={m.blocks} />
              </div>
            </li>
          ))}
        </ol>
      </Panel>
      {p.electives.length > 0 && (
        <Panel title={t("kits.path.electives")}>
          <Chips items={p.electives} />
        </Panel>
      )}
      <Panel title={t("kits.design.rationale")}>{p.rationale}</Panel>
    </div>
  );
}

export function TestList({ tests }: { tests: KitTest[] }) {
  return (
    <ul className="space-y-1">
      {tests.map((x) => (
        <li key={x.key} className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{testAdapter(x)}</Badge>
          <span>{x.title}</span>
          {x.http && (
            <code className="text-xs text-slate-500">{x.http.map((r) => `${r.method} ${r.path}`).join(", ")}</code>
          )}
          {x.files && <code className="text-xs text-slate-500">{x.files.map((f) => f.path).join(", ")}</code>}
        </li>
      ))}
    </ul>
  );
}

export function LessonView({ l }: { l: KitProjectLesson }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <p>{l.why}</p>
      {l.concepts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
          {t("kits.path.concepts")}:
          {l.concepts.map((c) => (
            <Badge key={c.block} tone={c.depth === "full" ? "brand" : "slate"}>
              {c.block} · {t(`kits.path.depth.${c.depth}`)}
            </Badge>
          ))}
        </div>
      )}
      {l.steps.map((s, i) => (
        <details key={i} className="rounded-md bg-white/60 p-2 dark:bg-slate-900/50">
          <summary className="cursor-pointer font-medium">
            {i + 1}. {s.title}
          </summary>
          <div className="mt-2">
            <Markdown>{s.text}</Markdown>
          </div>
        </details>
      ))}
      <Panel title={t("kits.path.task")}>{l.task}</Panel>
      {l.hints.length > 0 && (
        <Panel title={t("kits.path.hints")}>
          <List items={l.hints} />
        </Panel>
      )}
      <div className="text-xs text-slate-500">
        {t("kits.path.files")}: <code>{Object.keys(l.changes).join(", ") || "–"}</code>
        {l.deletes.length > 0 && ` · ${t("kits.path.deletes")}: ${l.deletes.join(", ")}`}
      </div>
    </div>
  );
}
