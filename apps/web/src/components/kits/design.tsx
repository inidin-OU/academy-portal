/** The topic's design (ADR 0185): starting a plan, and a panel around a part. */
import { askConfirm } from "@/components/dialogs";
import { joinDictation, WithDictation } from "@/components/dictation";
import { Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { type KitLevel, kitLevels } from "@academy/contracts";
import { type FormEvent, type ReactNode, useState } from "react";
import { euro } from "./common";

export function StartPlan({
  token,
  id,
  again,
  onStarted,
}: {
  token: string;
  id: string;
  again: boolean;
  onStarted: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState({
    goal: "",
    audience: "",
    targetLevel: "advanced" as KitLevel,
    hours: "30",
    notes: "",
    stepwise: true,
    costCap: "0",
  });
  const [open, setOpen] = useState(!again);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set =
    (k: "goal" | "audience" | "hours" | "notes" | "costCap" | "targetLevel") => (e: { target: { value: string } }) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!open)
    return (
      <Button variant="secondary" type="button" onClick={() => setOpen(true)}>
        {t("kits.plan.again")}
      </Button>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    const cap = Number(form.costCap);
    if (!(await askConfirm(t("kits.plan.confirm", { cap: euro(cap) })))) return;
    setBusy(true);
    setError(null);
    try {
      await api.topicKits.plan(token, id, {
        goal: form.goal,
        audience: form.audience,
        targetLevel: form.targetLevel,
        hours: Number(form.hours),
        notes: form.notes,
        stepwise: form.stepwise,
        costCap: cap,
      });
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
      <p className="text-sm text-slate-500">{t("kits.plan.intro")}</p>
      <Field label={t("kits.plan.goal")} hint={t("kits.plan.goalHint")}>
        <WithDictation onText={(said) => setForm((f) => ({ ...f, goal: joinDictation(f.goal, said) }))}>
          <Textarea value={form.goal} onChange={set("goal")} rows={2} required maxLength={1000} />
        </WithDictation>
      </Field>
      <Field label={t("kits.plan.audience")} hint={t("kits.plan.audienceHint")}>
        <WithDictation onText={(said) => setForm((f) => ({ ...f, audience: joinDictation(f.audience, said) }))}>
          <Textarea value={form.audience} onChange={set("audience")} rows={3} required maxLength={2000} />
        </WithDictation>
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("kits.plan.level")}>
          <Select value={form.targetLevel} onChange={set("targetLevel")}>
            {kitLevels.map((l) => (
              <option key={l} value={l}>
                {t(`kits.levels.${l}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("kits.plan.hours")}>
          <Input type="number" min={4} max={200} value={form.hours} onChange={set("hours")} required />
        </Field>
        <Field label={t("kits.plan.costCap")}>
          <Input type="number" min={0.5} max={50} step={0.5} value={form.costCap} onChange={set("costCap")} required />
        </Field>
      </div>
      <Field label={t("kits.plan.notes")}>
        <WithDictation onText={(said) => setForm((f) => ({ ...f, notes: joinDictation(f.notes, said) }))}>
          <Textarea value={form.notes} onChange={set("notes")} rows={2} maxLength={4000} />
        </WithDictation>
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
      <Button type="submit" disabled={busy}>
        {t("kits.plan.start")}
      </Button>
    </form>
  );
}

/** A boxed part of a result, so the parts stand apart instead of running into one block of text. */
export function Panel({
  title,
  children,
  tone = "plain",
  aside,
}: {
  title?: string;
  children: ReactNode;
  tone?: "plain" | "warn";
  aside?: ReactNode;
}) {
  return (
    <div
      className={`rounded-lg border p-3 text-sm ${tone === "warn" ? "border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30" : "border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/40"}`}
    >
      {(title || aside) && (
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          {title && <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</div>}
          {aside}
        </div>
      )}
      <div className="whitespace-pre-line leading-relaxed">{children}</div>
    </div>
  );
}
