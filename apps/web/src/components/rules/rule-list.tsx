"use client";
/** The rules part of the page: each rule with its trigger, conditions and actions, its buttons and its run log. */
import type { Dispatch, SetStateAction } from "react";
import type { RuleCondition, RuleRunView, RuleTrigger, RuleView } from "@academy/contracts";
import { Badge, Button } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { ruleResultText } from "@/lib/rule-results";
import type { Run } from "./common";

type Log = { id: string; runs: RuleRunView[] } | null;

export function RuleList({
  token,
  rules,
  run,
  load,
  edit,
  log,
  setLog,
  describe,
  conditionText,
}: {
  token: string;
  rules: RuleView[];
  run: Run;
  load: () => Promise<void>;
  edit: (r: RuleView | null) => void;
  log: Log;
  setLog: Dispatch<SetStateAction<Log>>;
  describe: (r: { trigger: RuleTrigger }) => string;
  conditionText: (c: RuleCondition) => string;
}) {
  const { t, maybe, dateTime, number } = useI18n();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="secondary" onClick={() => edit(null)}>
          {t("rules.new")}
        </Button>
      </div>
      {!rules.length && <p className="text-sm text-slate-500">{t("rules.none")}</p>}
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {rules.map((r) => (
          <li key={r.id} className="space-y-2 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{r.name}</span>
              <Badge tone={r.enabled ? "green" : "slate"}>{t(r.enabled ? "rules.on" : "rules.off")}</Badge>
              <span className="text-slate-500">{describe(r)}</span>
            </div>
            {r.conditions.length > 0 && (
              <p className="text-xs text-slate-500">{r.conditions.map(conditionText).join(" · ")}</p>
            )}
            <p className="text-xs text-slate-500">
              {r.actions.map((a) => t(`rules.actions.${a.type}`)).join(", ")} · {t("rules.runs", { n: number(r.runs) })}
              {r.lastRunAt && <> · {dateTime(r.lastRunAt)}</>}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => edit(r)}>
                {t("common.edit")}
              </Button>
              <Button
                variant="secondary"
                disabled={!r.enabled}
                onClick={() =>
                  void run(async () => {
                    const { subjects } = await api.rules.run(token, r.id);
                    await load();
                    return t("rules.ran", { n: subjects });
                  })
                }
              >
                {t("rules.runNow")}
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  void run(async () => {
                    if (log?.id === r.id) return setLog(null);
                    setLog({ id: r.id, runs: (await api.rules.runs(token, r.id)).runs });
                  })
                }
              >
                {t("rules.log")}
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  void run(async () => {
                    await api.rules.remove(token, r.id);
                    await load();
                    return t("rules.removed");
                  })
                }
              >
                {t("common.delete")}
              </Button>
            </div>
            {log?.id === r.id && (
              <ul className="space-y-1 rounded bg-slate-50 p-2 text-xs dark:bg-slate-900">
                {!log.runs.length && <li>{t("rules.noRuns")}</li>}
                {log.runs.map((x) => (
                  <li key={x.id}>
                    {dateTime(x.at)} · {x.person?.name ?? t("rules.erased")} ·{" "}
                    {t(`rules.subjects.${x.subject as "person"}`)} ·{" "}
                    <Badge tone={x.outcome === "done" ? "green" : "amber"}>{t(`rules.outcomes.${x.outcome}`)}</Badge>{" "}
                    {x.details
                      .map((d) => `${t(`rules.actions.${d.action}`)}: ${ruleResultText(maybe, d.result)}`)
                      .join(", ")}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
