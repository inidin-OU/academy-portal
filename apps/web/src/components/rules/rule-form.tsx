"use client";
/** The rule window's form: name, trigger, conditions, actions, the preview and saving. */
import type { Dispatch, ReactNode, SetStateAction } from "react";
import {
  ruleChangeFields,
  ruleTriggerTypes,
  type RuleAction,
  type RulePreview,
  type RuleTrigger,
  type RuleView,
} from "@academy/contracts";
import { Button, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { ConditionsEditor } from "./conditions-editor";
import { RuleActions } from "./rule-actions";
import { ruleBody as body, triggerOf, type Draft, type Options, type Run } from "./common";

export function RuleForm({
  token,
  draft,
  setDraft,
  editing,
  options,
  preview,
  setPreview,
  setAction,
  run,
  load,
  view,
}: {
  token: string;
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft | null>>;
  editing: RuleView | null;
  options: Options;
  preview: RulePreview | null;
  setPreview: Dispatch<SetStateAction<RulePreview | null>>;
  setAction: (i: number, a: RuleAction) => void;
  run: Run;
  load: () => Promise<void>;
  view: ReactNode;
}) {
  const { t, number } = useI18n();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          if (editing) await api.rules.update(token, editing.id, body(draft));
          else await api.rules.create(token, body(draft));
          setDraft(null);
          await load();
          return t("rules.saved");
        });
      }}
    >
      {view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("rules.name")}>
          <Input
            required
            maxLength={120}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </Field>
        <Field label={t("rules.trigger")}>
          <Select
            value={draft.trigger.type}
            onChange={(e) => setDraft({ ...draft, trigger: triggerOf(e.target.value as RuleTrigger["type"]) })}
          >
            {ruleTriggerTypes.map((x) => (
              <option key={x} value={x}>
                {t(`rules.triggers.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        {draft.trigger.type === "field_changed" && (
          <Field label={t("rules.field")}>
            <Select
              value={draft.trigger.field}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  trigger: { type: "field_changed", field: e.target.value as (typeof ruleChangeFields)[number] },
                })
              }
            >
              {ruleChangeFields.map((f) => (
                <option key={f} value={f}>
                  {t(`rules.changeFields.${f}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {(draft.trigger.type === "round_overdue" || draft.trigger.type === "evidence_expiring") && (
          <Field label={t(draft.trigger.type === "round_overdue" ? "rules.overdueDays" : "rules.expiringDays")}>
            <Input
              type="number"
              min={draft.trigger.type === "round_overdue" ? 0 : 1}
              max={365}
              value={draft.trigger.days}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  trigger: { ...draft.trigger, days: Math.max(0, Number(e.target.value) || 0) } as RuleTrigger,
                })
              }
            />
          </Field>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
        />
        {t("rules.enabled")}
      </label>
      <ConditionsEditor
        value={draft.conditions}
        options={options}
        onChange={(conditions) => setDraft({ ...draft, conditions })}
      />
      <RuleActions draft={draft} setDraft={setDraft} options={options} setAction={setAction} />
      {preview && (
        <p role="status" className="text-sm">
          {t("rules.affects", { n: number(preview.people) })}
          {preview.subjects !== preview.people && <> ({t("rules.rounds", { n: number(preview.subjects) })})</>}
          {preview.sample.length > 0 && (
            <span className="block text-xs text-slate-500">{preview.sample.map((p) => p.name).join(", ")}</span>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => void run(async () => setPreview(await api.rules.preview(token, body(draft))))}
        >
          {t("rules.preview")}
        </Button>
        <Button type="submit">{t(editing ? "common.save" : "common.create")}</Button>
        <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
