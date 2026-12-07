"use client";
/** The list of conditions on employment fields, shared by the rule and the team window. */
import { ruleFields, ruleOperators, type RuleCondition } from "@academy/contracts";
import { Button, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { needsValues, type Options } from "./common";

export function ConditionsEditor({
  value,
  onChange,
  options,
}: {
  value: RuleCondition[];
  onChange: (v: RuleCondition[]) => void;
  options: Options;
}) {
  const { t } = useI18n();
  const set = (i: number, patch: Partial<RuleCondition>) =>
    onChange(value.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium">{t("rules.conditions")}</span>
      {!value.length && <p className="text-xs text-slate-500">{t("rules.everyone")}</p>}
      {value.map((c, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <Select
            className="w-40"
            aria-label={t("rules.field")}
            value={c.field}
            onChange={(e) => set(i, { field: e.target.value as RuleCondition["field"] })}
          >
            {ruleFields.map((f) => (
              <option key={f} value={f}>
                {t(`rules.fields.${f}`)}
              </option>
            ))}
          </Select>
          <Select
            className="w-40"
            aria-label={t("rules.operator")}
            value={c.op}
            onChange={(e) => set(i, { op: e.target.value as RuleCondition["op"] })}
          >
            {ruleOperators.map((o) => (
              <option key={o} value={o}>
                {t(`rules.ops.${o}`)}
              </option>
            ))}
          </Select>
          {needsValues(c.op) && (
            <>
              <Input
                className="min-w-0 flex-1"
                list={`rule-values-${c.field}`}
                aria-label={t("rules.values")}
                placeholder={t("rules.valuesHint")}
                value={c.values.join(", ")}
                onChange={(e) =>
                  set(i, {
                    values: e.target.value
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean),
                  })
                }
              />
              <datalist id={`rule-values-${c.field}`}>
                {options.values[c.field].map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            aria-label={t("common.delete")}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            ✕
          </Button>
        </div>
      ))}
      {value.length < 10 && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => onChange([...value, { field: "department", op: "is", values: [] }])}
        >
          {t("rules.addCondition")}
        </Button>
      )}
    </div>
  );
}
